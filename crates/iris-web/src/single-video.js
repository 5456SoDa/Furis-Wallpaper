// Driver for the generated single-video page (see single_video_page in
// protocol.rs). Served as its own file because WALLPAPER_CSP allows scripts
// only from iris://wallpaper — never inline.
(function () {
  var v = document.getElementById("v");
  if (!v) return;
  var state = document.getElementById("state");
  var links = document.getElementById("codec-links");
  // Playback settings the daemon injects before this script runs
  // (scale, loop, mute, rate). Defaults match a plain looping wallpaper.
  var cfg = window.__lumoraVideo || {};
  if (cfg.scale === "fit") v.style.objectFit = "contain";
  else if (cfg.scale === "stretch") v.style.objectFit = "fill";
  else if (cfg.scale === "center") v.style.objectFit = "none";
  if (cfg.loop === false) v.removeAttribute("loop");
  if (cfg.muted === false) v.removeAttribute("muted");
  if (typeof cfg.rate === "number" && cfg.rate > 0) {
    try { v.playbackRate = cfg.rate; } catch (e) { /* ignore */ }
  }
  v.src = "media";
  function play() {
    try {
      var p = v.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) { /* ignore */ }
  }
  play();
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) play();
  });
  function showCodecError() {
    document.title = "codec-error";
    if (state) state.style.display = "flex";
    if (links) links.style.display = "block";
  }
  v.addEventListener("error", showCodecError);
  v.addEventListener("stalled", function () {
    if (v.networkState === 3) showCodecError();
  });
  // FPS cap pushed by the daemon bridge (iris-fps-cap event / window.iris.fpsCap;
  // 0 = uncapped). A <video> cannot be frame-throttled directly, so count
  // presented frames with requestVideoFrameCallback and pause once the cap
  // for the current one-second window is spent, resuming at the next window.
  var cap = 0;
  var frames = 0;
  var windowStart = 0;
  var limited = false;
  function effCap() {
    if (typeof window.iris === "object" && window.iris && typeof window.iris.fpsCap === "number") {
      return window.iris.fpsCap;
    }
    return cap;
  }
  function onFrame() {
    var c = effCap();
    if (!c || c <= 0) {
      frames = 0;
      windowStart = 0;
      limited = false;
      return;
    }
    var now = performance.now();
    if (windowStart === 0 || now - windowStart >= 1000) {
      frames = 0;
      windowStart = now;
      if (limited) {
        limited = false;
        play();
      }
    }
    frames += 1;
    if (frames > c && !limited) {
      limited = true;
      try { v.pause(); } catch (e) { /* ignore */ }
      // Wake up at the next window even if no further frame is presented
      // while paused (a paused video stops firing frame callbacks).
      setTimeout(function () {
        if (limited) {
          limited = false;
          frames = 0;
          windowStart = performance.now();
          play();
        }
      }, Math.max(1, 1000 - (now - windowStart)));
    }
  }
  function watch() {
    if (typeof v.requestVideoFrameCallback === "function") {
      v.requestVideoFrameCallback(function () {
        onFrame();
        watch();
      });
    }
  }
  watch();
  window.addEventListener("iris-fps-cap", function (e) {
    cap = (e && e.detail) || 0;
    frames = 0;
    windowStart = 0;
  });
})();
