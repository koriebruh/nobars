//! Stateless timing calculations for the direct media player.
//! All values are seconds except elapsed_ms. The Wasm ABI uses only scalars.
#![cfg_attr(target_arch = "wasm32", no_std)]

#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    core::arch::wasm32::unreachable()
}

/// Project the server timestamp onto the local media timeline.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn target(
    position: f64,
    elapsed_ms: f64,
    playing: i32,
    duration: f64,
    speed: f64,
) -> f64 {
    let elapsed = if playing == 0 {
        0.0
    } else {
        elapsed_ms.max(0.0)
    };
    (position + elapsed * speed / 1000.0).min(duration).max(0.0)
}

/// Return a small rate correction, or zero to request a hard seek.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn rate(drift: f64) -> f64 {
    if !drift.is_finite() || drift.abs() > 1.25 {
        return 0.0;
    }
    if drift.abs() < 0.09 {
        return 1.0;
    }
    1.0 + (drift * 0.15).clamp(-0.05, 0.05)
}

/// Desired live playhead in seconds. Avoid tiny seeks while the jitter buffer is healthy.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn live_target(current: f64, buffered_end: f64) -> f64 {
    const MAX_DELAY: f64 = 0.70;
    const BUFFER: f64 = 0.20;
    if buffered_end - current > MAX_DELAY {
        return buffered_end - BUFFER;
    }
    current
}

/// Convert a pointer position to media coordinates, excluding the letterbox.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn relative(position: f64, container_size: f64, rendered_size: f64) -> f64 {
    if rendered_size <= 0.0 {
        return -1.0;
    }
    0.5 + (position - container_size / 2.0) / rendered_size
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn paused_or_future_timestamp() {
        assert_eq!(target(4., 3100., 0, 20., 2.), 4.);
        assert_eq!(target(4., -150., 1, 20., 1.), 4.);
    }
    #[test]
    fn speed_and_end_of_media() {
        assert_eq!(target(1., 2000., 1, 20., 1.5), 4.);
        assert_eq!(target(19., 2000., 1, 20., 1.), 20.);
    }
    #[test]
    fn live_buffer_and_letterboxing() {
        assert_eq!(live_target(2.0, 2.3), 2.0);
        assert_eq!(live_target(2.0, 4.2), 4.0);
        assert_eq!(relative(100., 200., 100.), 0.5);
        assert_eq!(relative(50., 200., 100.), 0.);
        assert!(relative(10., 200., 100.) < 0.);
    }
    #[test]
    fn bounded_correction() {
        assert_eq!(rate(0.01), 1.);
        assert_eq!(rate(-0.5), 0.95);
        assert_eq!(rate(1.0), 1.05);
        assert_eq!(rate(-1.5), 0.);
    }
}
