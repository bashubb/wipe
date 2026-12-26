/* Wipe blur editor: blur, pixelate or black out parts of a photo. Works in the browser; the photo is never uploaded. */
(function (root) {
  "use strict";

  function boxBlurRegion(d, w, h, r) {
    /* three box-blur passes on RGBA data, horizontal then vertical */
    var tmp = new Uint8ClampedArray(d.length);
    function pass(src, dst, horiz) {
      var len = horiz ? w : h, lines = horiz ? h : w, stride = horiz ? 4 : w * 4, lstride = horiz ? w * 4 : 4;
      for (var l = 0; l < lines; l++) {
        var base = l * lstride;
        for (var c = 0; c < 4; c++) {
          var sum = 0, cnt = 0, i;
          for (i = 0; i <= r && i < len; i++) { sum += src[base + i * stride + c]; cnt++; }
          for (i = 0; i < len; i++) {
            dst[base + i * stride + c] = sum / cnt;
            var add = i + r + 1, rem = i - r;
            if (add < len) { sum += src[base + add * stride + c]; cnt++; }
            if (rem >= 0) { sum -= src[base + rem * stride + c]; cnt--; }
          }
        }
      }
    }
    for (var k = 0; k < 3; k++) { pass(d, tmp, true); pass(tmp, d, false); }
  }

  function applyOp(ctx, bmpCanvas, op) {
    var x = Math.round(op.x), y = Math.round(op.y), w = Math.round(op.w), h = Math.round(op.h);
    if (w < 1 || h < 1) return;
    if (op.mode === "black") { ctx.fillStyle = "#000"; ctx.fillRect(x, y, w, h); return; }
    if (op.mode === "pixel") {
      var s = Math.max(2, Math.round(op.strength)), sw = Math.max(1, Math.round(w / s)), sh = Math.max(1, Math.round(h / s));
      var t = document.createElement("canvas"); t.width = sw; t.height = sh;
      var tc = t.getContext("2d"); tc.imageSmoothingEnabled = true; tc.drawImage(bmpCanvas, x, y, w, h, 0, 0, sw, sh);
      ctx.save(); ctx.imageSmoothingEnabled = false; ctx.drawImage(t, 0, 0, sw, sh, x, y, w, h); ctx.restore(); return;
    }
    var img = ctx.getImageData(x, y, w, h);
    boxBlurRegion(img.data, w, h, Math.max(1, Math.round(op.strength)));
    ctx.putImageData(img, x, y);
  }

  root.BlurMath = { boxBlurRegion: boxBlurRegion };
  if (typeof document === "undefined") return;

  var $ = function (id) { return document.getElementById(id); };
  var input = $("file"), drop = $("drop"), stage = $("stage"), cv = $("cv"), sel = $("sel"), ctx = cv.getContext("2d", { willReadFrequently: true }),
      undoBtn = $("undo"), clearBtn = $("clear"), save = $("save"), share = $("share"), strength = $("strength"), fmtEl = $("fmt"), msg = $("msg"), cta = $("tool-cta"), tools = $("tools");
  var base = null, baseCanvas = null, ops = [], drag = null, mode = "blur", MAX = 4096, srcName = "photo";

  function render() {
    ctx.drawImage(baseCanvas, 0, 0);
    ops.forEach(function (o) { applyOp(ctx, baseCanvas, o); });
    undoBtn.disabled = ops.length === 0; clearBtn.disabled = ops.length === 0;
  }

  function load(file) {
    msg.textContent = "";
    var p = window.createImageBitmap ? createImageBitmap(file, { imageOrientation: "from-image" }).catch(function () { return viaImage(file); }) : viaImage(file);
    p.then(function (bmp) {
      var w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight, s = Math.min(1, MAX / Math.max(w, h));
      var W = Math.round(w * s), H = Math.round(h * s);
      baseCanvas = document.createElement("canvas"); baseCanvas.width = W; baseCanvas.height = H;
      baseCanvas.getContext("2d").drawImage(bmp, 0, 0, W, H);
      cv.width = W; cv.height = H; ops = []; stage.hidden = false; cta.hidden = true;
      srcName = file.name.replace(/\.[^.]+$/, "") || "photo";
      render();
    }).catch(function () { msg.textContent = "This photo could not be opened in this browser. HEIC photos work in Safari; elsewhere convert it to JPG first."; });
  }
  function viaImage(file) {
    return new Promise(function (ok, bad) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () { ok(im); URL.revokeObjectURL(u); }; im.onerror = function () { URL.revokeObjectURL(u); bad(new Error("decode")); }; im.src = u;
    });
  }

  function pt(e) {
    var r = cv.getBoundingClientRect();
    return { x: Math.max(0, Math.min(cv.width, (e.clientX - r.left) * cv.width / r.width)), y: Math.max(0, Math.min(cv.height, (e.clientY - r.top) * cv.height / r.height)) };
  }
  cv.addEventListener("pointerdown", function (e) { cv.setPointerCapture(e.pointerId); drag = { a: pt(e), b: pt(e) }; });
  cv.addEventListener("pointermove", function (e) {
    if (!drag) return; drag.b = pt(e);
    var r = cv.getBoundingClientRect(), k = r.width / cv.width;
    var x = Math.min(drag.a.x, drag.b.x) * k, y = Math.min(drag.a.y, drag.b.y) * k, w = Math.abs(drag.a.x - drag.b.x) * k, h = Math.abs(drag.a.y - drag.b.y) * k;
    sel.hidden = false; sel.style.left = x + "px"; sel.style.top = y + "px"; sel.style.width = w + "px"; sel.style.height = h + "px";
  });
  function end() {
    if (!drag) return;
    var x = Math.min(drag.a.x, drag.b.x), y = Math.min(drag.a.y, drag.b.y), w = Math.abs(drag.a.x - drag.b.x), h = Math.abs(drag.a.y - drag.b.y);
    drag = null; sel.hidden = true;
    if (w < 8 || h < 8) return;
    var unit = Math.max(cv.width, cv.height) / 100; /* strength is relative to the photo size */
    ops.push({ x: x, y: y, w: w, h: h, mode: mode, strength: Number(strength.value) * unit / 4 });
    render();
  }
  cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", function () { drag = null; sel.hidden = true; });

  Array.prototype.forEach.call(tools.querySelectorAll("button"), function (b) {
    b.addEventListener("click", function () {
      mode = b.getAttribute("data-mode");
      Array.prototype.forEach.call(tools.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
    });
  });
  undoBtn.addEventListener("click", function () { ops.pop(); render(); });
  clearBtn.addEventListener("click", function () { ops = []; render(); });

  function blob(cb) { var png = fmtEl.value === "png"; cv.toBlob(cb, png ? "image/png" : "image/jpeg", 0.92); }
  function name() { return srcName + "-blurred." + (fmtEl.value === "png" ? "png" : "jpg"); }
  save.addEventListener("click", function () {
    blob(function (b) {
      if (!b) { msg.textContent = "Could not save this photo."; return; }
      var a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = name(); document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      msg.textContent = "Saved. This copy has no location, date or camera details."; cta.hidden = false;
    });
  });
  if (navigator.canShare && navigator.share) {
    share.hidden = false;
    share.addEventListener("click", function () {
      blob(function (b) {
        var f = new File([b], name(), { type: b.type });
        if (!navigator.canShare({ files: [f] })) { msg.textContent = "Sharing is not available here. Use Save instead."; return; }
        navigator.share({ files: [f] }).then(function () { cta.hidden = false; }).catch(function () {});
      });
    });
  }
  input.addEventListener("change", function () { if (input.files[0]) load(input.files[0]); input.value = ""; });
  ["dragenter", "dragover"].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
  ["dragleave", "drop"].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
  drop.addEventListener("drop", function (e) { var f = e.dataTransfer && e.dataTransfer.files[0]; if (f) load(f); });
})(typeof window !== "undefined" ? window : globalThis);
