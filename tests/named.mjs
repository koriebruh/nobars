// A room asks for a name first. Gives a page or context one, as if it had been here before:
// "Teman 1", "Teman 2", … in the order they are opened. tests/lobby.mjs tests the asking itself.
let count = 0
export async function named(target) {
  await target.addInitScript((name) => {
    try {
      if (window === top) localStorage.nobarName ??= name
    } catch {} // about:blank has no storage
  }, 'Teman ' + ++count)
  return target
}
