(function () {
  "use strict";
  var input = document.getElementById("file");
  var drop = document.getElementById("drop");
  var verdict = document.getElementById("verdict");
  var result = document.getElementById("result");
  var cta = document.getElementById("tool-cta");

  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }

  function group(title, rows, emptyText) {
    var g = el("section", undefined, "group");
    g.appendChild(el("h3", title));
    if (!rows.length) { g.appendChild(el("p", emptyText, "none")); return g; }
    var dl = el("dl");
    rows.forEach(function (r) { dl.appendChild(el("dt", r[0])); dl.appendChild(el("dd", r[1])); });
    g.appendChild(dl);
    return g;
  }

  function fmtDate(s) {
    var m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(s || "");
    return m ? m[1] + "-" + m[2] + "-" + m[3] + " " + m[4] + ":" + m[5] : s;
  }

  function render(r, name) {
    var where = [], when = [], device = [], person = [], shot = [];
    if (r.where.lat !== undefined) {
      where.push(["Latitude", r.where.lat.toFixed(5)]);
      where.push(["Longitude", r.where.lon.toFixed(5)]);
    }
    if (r.where.altitude !== undefined) where.push(["Altitude", Math.round(r.where.altitude) + " m"]);
    if (r.where.direction !== undefined) where.push(["Facing", Math.round(r.where.direction) + "°"]);
    if (r.when.taken) when.push(["Taken", fmtDate(r.when.taken) + (r.when.offset ? " (" + r.when.offset + ")" : "")]);
    if (r.when.digitized && r.when.digitized !== r.when.taken) when.push(["Digitized", fmtDate(r.when.digitized)]);
    if (r.device.make || r.device.model) device.push(["Device", [r.device.make, r.device.model].filter(Boolean).join(" ")]);
    if (r.device.lens) device.push(["Lens", r.device.lens]);
    if (r.device.software) device.push(["Software", r.device.software]);
    if (r.device.serial) device.push(["Serial number", r.device.serial]);
    if (r.person.artist) person.push(["Author", r.person.artist]);
    if (r.person.owner) person.push(["Camera owner", r.person.owner]);
    if (r.person.copyright) person.push(["Copyright", r.person.copyright]);
    if (r.person.description) person.push(["Caption", r.person.description]);
    Object.keys(r.shot).forEach(function (k) {
      var label = { exposure: "Exposure", aperture: "Aperture", iso: "ISO", focal: "Focal length", size: "Size" }[k];
      shot.push([label, r.shot[k]]);
    });

    var sensitive = where.length > 0 || person.length > 0 || device.some(function (d) { return d[0] === "Serial number"; });
    verdict.hidden = false;
    verdict.className = "verdict " + (where.length ? "warn" : "ok");
    verdict.replaceChildren();
    if (!r.hasExif) {
      verdict.appendChild(el("h2", "No EXIF data found"));
      verdict.appendChild(el("p", "This file has no EXIF block, so there is no location, date or camera details to read. Messaging apps and some editors remove it when they save a copy."));
    } else if (where.length) {
      verdict.appendChild(el("h2", "This photo contains a GPS location"));
      verdict.appendChild(el("p", "Anyone who gets this exact file can read where it was taken. It also lists " + (r.tagCount) + " metadata fields in total."));
    } else {
      verdict.appendChild(el("h2", "No GPS location in this file"));
      verdict.appendChild(el("p", "The file has " + r.tagCount + " metadata fields, including the date and camera details below."));
    }

    result.hidden = !r.hasExif;
    result.replaceChildren();
    if (r.hasExif) {
      result.appendChild(group("Where", where, "No location stored."));
      result.appendChild(group("When", when, "No date stored."));
      result.appendChild(group("Device", device, "No device details stored."));
      result.appendChild(group("Who", person, "No author, owner or copyright stored."));
      result.appendChild(group("Camera settings", shot, "No camera settings stored."));
    }
    cta.hidden = !(sensitive || r.hasExif);
    result.setAttribute("aria-label", "Metadata of " + name);
  }

  function handle(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onerror = function () {
      verdict.hidden = false; verdict.className = "verdict";
      verdict.replaceChildren(el("h2", "Could not read this file"), el("p", "Try another photo."));
      result.hidden = true; cta.hidden = true;
    };
    reader.onload = function () {
      var r;
      try { r = window.ExifReader.parse(reader.result); }
      catch (e) { r = { hasExif: false, tagCount: 0, where: {}, when: {}, device: {}, person: {}, shot: {} }; }
      render(r, file.name);
      verdict.setAttribute("tabindex", "-1");
      verdict.focus({ preventScroll: false });
    };
    reader.readAsArrayBuffer(file);
  }

  input.addEventListener("change", function () { handle(input.files && input.files[0]); input.value = ""; });
  ["dragenter", "dragover"].forEach(function (t) {
    drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add("over"); });
  });
  ["dragleave", "drop"].forEach(function (t) {
    drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove("over"); });
  });
  drop.addEventListener("drop", function (e) {
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    handle(f);
  });
})();
