// Preload — released camera handling.
//
// Symptom this fixes: after using a camera extension (ML2Scratch / handpose /
// facemesh) and closing the app, relaunching could no longer open the webcam
// (it reported "device in use" or showed a grey, non-updating frame). Root
// cause: ml5/tfjs and Scratch's VideoProvider obtain a MediaStream via
// get-user-media-promise and the process is force-exited (app.exit(0)) before
// the OS hands the USB camera back, so the device driver stays locked.
//
// Fix: wrap getUserMedia so we keep a reference to every live MediaStream, and
// expose window.__stopAllCameras() so the main process can stop the tracks
// (the proper, graceful device release) just before it exits.
//
// IMPORTANT: this file runs with contextIsolation DISABLED (see main.js), so it
// shares the page's main world directly — assigning navigator.mediaDevices.
// getUserMedia here patches the exact function the bundle later calls. (The old
// approach injected an inline <script> to reach the main world, but the page's
// Content-Security-Policy blocked it, so the wrapper never installed.)

(function installCameraRelease () {
    if (window.__camPatchInstalled) return;
    window.__camPatchInstalled = true;

    const live = new Set();
    const remember = stream => {
        live.add(stream);
        // Drop the reference once the stream ends on its own so the set does not
        // grow without bound across device switches / video toggles.
        stream.addEventListener('inactive', () => live.delete(stream));
        return stream;
    };

    // Modern promise-based API — Scratch's VideoProvider (via get-user-media-
    // promise) and recent ml5/tfjs all funnel through this.
    const md = navigator.mediaDevices;
    if (md && typeof md.getUserMedia === 'function') {
        const orig = md.getUserMedia.bind(md);
        md.getUserMedia = constraints => orig(constraints).then(remember);
    }

    // Legacy callback-based API, in case any older code path uses it.
    const legacy = navigator.getUserMedia || navigator.webkitGetUserMedia || navigator.mozGetUserMedia;
    if (legacy) {
        const lorig = legacy.bind(navigator);
        navigator.getUserMedia = (constraints, onOk, onErr) =>
            lorig(constraints, stream => { remember(stream); if (onOk) onOk(stream); }, onErr);
    }

    // Returns how many tracks were stopped, so the main process can log/confirm
    // a camera was actually released before it exits.
    window.__stopAllCameras = () => {
        let n = 0;
        live.forEach(s => {
            try {
                s.getTracks().forEach(t => { t.stop(); n++; });
            } catch (e) { /* track already gone */ }
        });
        live.clear();
        return n;
    };

    // Belt-and-suspenders: also release on a normal page teardown (Ctrl+R reload).
    window.addEventListener('pagehide', window.__stopAllCameras);
})();
