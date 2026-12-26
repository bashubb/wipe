/* Local EXIF reader for the Wipe EXIF viewer. Reads JPEG, HEIC/HEIF, PNG and WebP in memory.
   Nothing is uploaded: there is no network code in this file. */
(function (root) {
  "use strict";

  var TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

  function ascii(dv, off, len) {
    var s = "";
    for (var i = 0; i < len && off + i < dv.byteLength; i++) {
      var c = dv.getUint8(off + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  function readTiff(dv, base) {
    if (base + 8 > dv.byteLength) return null;
    var o = ascii(dv, base, 2);
    var le = o === "II";
    if (!le && o !== "MM") return null;
    if (dv.getUint16(base + 2, le) !== 42) return null;
    var tags = { ifd0: {}, exif: {}, gps: {}, count: 0 };

    function value(type, count, valOff) {
      var size = (TYPE_SIZE[type] || 1) * count;
      var at = size <= 4 ? valOff : base + dv.getUint32(valOff, le);
      if (at < 0 || at + size > dv.byteLength) return null;
      if (type === 2) return ascii(dv, at, count).trim();
      var out = [];
      var n = Math.min(count, 64);
      for (var i = 0; i < n; i++) {
        var p = at + i * TYPE_SIZE[type];
        if (type === 1 || type === 7) out.push(dv.getUint8(p));
        else if (type === 3) out.push(dv.getUint16(p, le));
        else if (type === 4) out.push(dv.getUint32(p, le));
        else if (type === 9) out.push(dv.getInt32(p, le));
        else if (type === 5) { var d = dv.getUint32(p + 4, le); out.push(d ? dv.getUint32(p, le) / d : 0); }
        else if (type === 10) { var d2 = dv.getInt32(p + 4, le); out.push(d2 ? dv.getInt32(p, le) / d2 : 0); }
        else return null;
      }
      return count === 1 ? out[0] : out;
    }

    function ifd(rel, into, follow) {
      var p = base + rel;
      if (p < base || p + 2 > dv.byteLength) return;
      var n = dv.getUint16(p, le);
      if (n > 500) return;
      for (var i = 0; i < n; i++) {
        var e = p + 2 + i * 12;
        if (e + 12 > dv.byteLength) break;
        var tag = dv.getUint16(e, le), type = dv.getUint16(e + 2, le), count = dv.getUint32(e + 4, le);
        tags.count++;
        if (follow && tag === 0x8769) { ifd(dv.getUint32(e + 8, le), tags.exif, false); continue; }
        if (follow && tag === 0x8825) { ifd(dv.getUint32(e + 8, le), tags.gps, false); continue; }
        if (count > 4096 && type !== 2 && type !== 7) continue;
        var v = value(type, count, e + 8);
        if (v !== null && v !== undefined) into[tag] = v;
      }
    }

    ifd(dv.getUint32(base + 4, le), tags.ifd0, true);
    return tags;
  }

  function findHeic(dv) {
    function box(off, end) {
      if (off + 8 > end) return null;
      var size = dv.getUint32(off), type = ascii(dv, off + 4, 4), hdr = 8;
      if (size === 1) { size = dv.getUint32(off + 12); hdr = 16; }
      else if (size === 0) size = end - off;
      if (size < hdr || off + size > end) size = end - off;
      return { type: type, start: off + hdr, end: off + size, next: off + size };
    }
    function kids(start, end) {
      var out = [], p = start, b;
      while ((b = box(p, end)) && b.next > p) { out.push(b); p = b.next; }
      return out;
    }
    var top = kids(0, dv.byteLength), meta = null, i;
    for (i = 0; i < top.length; i++) if (top[i].type === "meta") meta = top[i];
    if (!meta) return null;
    var inner = kids(meta.start + 4, meta.end), iinf = null, iloc = null;
    for (i = 0; i < inner.length; i++) {
      if (inner[i].type === "iinf") iinf = inner[i];
      if (inner[i].type === "iloc") iloc = inner[i];
    }
    if (!iinf || !iloc) return null;

    var exifId = null, ver = dv.getUint8(iinf.start);
    var infes = kids(iinf.start + (ver === 0 ? 6 : 8), iinf.end);
    infes.forEach(function (b) {
      if (b.type !== "infe") return;
      var v = dv.getUint8(b.start), p = b.start + 4, id;
      if (v < 2) return;
      if (v === 2) { id = dv.getUint16(p); p += 2; } else { id = dv.getUint32(p); p += 4; }
      p += 2;
      if (ascii(dv, p, 4) === "Exif") exifId = id;
    });
    if (exifId === null) return null;

    var lv = dv.getUint8(iloc.start), q = iloc.start + 4;
    var sizes = dv.getUint8(q), sizes2 = dv.getUint8(q + 1); q += 2;
    var offSize = sizes >> 4, lenSize = sizes & 15, baseSize = sizes2 >> 4, idxSize = lv > 0 ? (sizes2 & 15) : 0;
    function rd(n, p) { return n === 0 ? 0 : n === 4 ? dv.getUint32(p) : n === 8 ? dv.getUint32(p) * 4294967296 + dv.getUint32(p + 4) : n === 2 ? dv.getUint16(p) : 0; }
    var items;
    if (lv < 2) { items = dv.getUint16(q); q += 2; } else { items = dv.getUint32(q); q += 4; }
    for (var k = 0; k < items; k++) {
      var id2;
      if (lv < 2) { id2 = dv.getUint16(q); q += 2; } else { id2 = dv.getUint32(q); q += 4; }
      if (lv > 0) q += 2;
      q += 2;
      var baseOff = rd(baseSize, q); q += baseSize;
      var ext = dv.getUint16(q); q += 2;
      for (var x = 0; x < ext; x++) {
        if (lv > 0 && idxSize) q += idxSize;
        var eo = rd(offSize, q); q += offSize;
        var el = rd(lenSize, q); q += lenSize;
        if (id2 === exifId && x === 0) {
          var at = baseOff + eo;
          if (at + 4 > dv.byteLength) return null;
          return at + 4 + dv.getUint32(at);
        }
      }
    }
    return null;
  }

  function locate(buf) {
    var dv = new DataView(buf), n = dv.byteLength;
    if (n < 12) return { dv: dv, kind: "unknown", tiff: null };
    if (dv.getUint16(0) === 0xFFD8) {
      var p = 2;
      while (p + 4 < n) {
        if (dv.getUint8(p) !== 0xFF) break;
        var m = dv.getUint8(p + 1), len = dv.getUint16(p + 2);
        if (m === 0xDA) break;
        if (m === 0xE1 && ascii(dv, p + 4, 4) === "Exif") return { dv: dv, kind: "JPEG", tiff: p + 10 };
        p += 2 + len;
      }
      return { dv: dv, kind: "JPEG", tiff: null };
    }
    if (ascii(dv, 4, 4) === "ftyp") {
      var t = null;
      try { t = findHeic(dv); } catch (e) { t = null; }
      return { dv: dv, kind: "HEIC", tiff: t };
    }
    if (dv.getUint32(0) === 0x89504E47) {
      var q = 8;
      while (q + 12 <= n) {
        var l = dv.getUint32(q), ty = ascii(dv, q + 4, 4);
        if (ty === "eXIf") return { dv: dv, kind: "PNG", tiff: q + 8 };
        q += 12 + l;
      }
      return { dv: dv, kind: "PNG", tiff: null };
    }
    if (ascii(dv, 0, 4) === "RIFF" && ascii(dv, 8, 4) === "WEBP") {
      var r = 12;
      while (r + 8 <= n) {
        var rl = dv.getUint32(r + 4, true), rt = ascii(dv, r, 4);
        if (rt === "EXIF") return { dv: dv, kind: "WebP", tiff: ascii(dv, r + 8, 4) === "Exif" ? r + 14 : r + 8 };
        r += 8 + rl + (rl & 1);
      }
      return { dv: dv, kind: "WebP", tiff: null };
    }
    return { dv: dv, kind: "unknown", tiff: null };
  }

  function dms(v, ref) {
    if (!Array.isArray(v) || v.length < 3) return null;
    var d = v[0] + v[1] / 60 + v[2] / 3600;
    return (ref === "S" || ref === "W") ? -d : d;
  }

  function parse(buf) {
    var loc = locate(buf);
    var out = { kind: loc.kind, hasExif: false, tagCount: 0, where: {}, when: {}, device: {}, person: {}, shot: {} };
    if (loc.tiff === null) return out;
    var t = readTiff(loc.dv, loc.tiff);
    if (!t) return out;
    out.hasExif = true;
    out.tagCount = t.count;
    var a = t.ifd0, e = t.exif, g = t.gps;

    var lat = dms(g[2], g[1]), lon = dms(g[4], g[3]);
    if (lat !== null && lon !== null && isFinite(lat) && isFinite(lon) && (lat !== 0 || lon !== 0)) {
      out.where.lat = lat; out.where.lon = lon;
    }
    if (typeof g[6] === "number") out.where.altitude = (g[5] === 1 ? -g[6] : g[6]);
    if (typeof g[17] === "number") out.where.direction = g[17];

    if (e[0x9003]) out.when.taken = e[0x9003];
    else if (a[0x0132]) out.when.taken = a[0x0132];
    if (e[0x9004]) out.when.digitized = e[0x9004];
    if (e[0x9011]) out.when.offset = e[0x9011];

    if (a[0x010F]) out.device.make = a[0x010F];
    if (a[0x0110]) out.device.model = a[0x0110];
    if (e[0xA434]) out.device.lens = e[0xA434];
    if (a[0x0131]) out.device.software = a[0x0131];
    if (e[0xA431]) out.device.serial = String(e[0xA431]);

    if (a[0x013B]) out.person.artist = a[0x013B];
    if (a[0x8298]) out.person.copyright = a[0x8298];
    if (e[0xA430]) out.person.owner = e[0xA430];
    if (a[0x010E]) out.person.description = a[0x010E];

    if (typeof e[0x829A] === "number") out.shot.exposure = e[0x829A] >= 1 ? e[0x829A] + " s" : "1/" + Math.round(1 / e[0x829A]) + " s";
    if (typeof e[0x829D] === "number") out.shot.aperture = "f/" + (Math.round(e[0x829D] * 10) / 10);
    if (e[0x8827] !== undefined) out.shot.iso = String(Array.isArray(e[0x8827]) ? e[0x8827][0] : e[0x8827]);
    if (typeof e[0x920A] === "number") out.shot.focal = (Math.round(e[0x920A] * 10) / 10) + " mm";
    if (e[0xA002] && e[0xA003]) out.shot.size = e[0xA002] + " × " + e[0xA003] + " px";
    return out;
  }

  root.ExifReader = { parse: parse };
})(typeof window !== "undefined" ? window : globalThis);
