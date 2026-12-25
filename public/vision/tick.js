// drives the effect even in a hidden tab; a little faster than the camera so no frame is missed
setInterval(() => postMessage(0), 1000 / 40)
