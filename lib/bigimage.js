/*
 * bigimage.js — แตกภาพสแกนขนาดใหญ่ใน PDF (เช่น 9921×14034 px) แบบย่อขนาดทีละแถว
 * เพื่อไม่ให้ iPad หน่วยความจำเต็ม (pdf.js ต้องแตกภาพเต็มขนาดก่อนวาด)
 * ใช้ pdf-lib อ่านโครงสร้าง PDF และ DecompressionStream แตก FlateDecode
 */
(function () {
  'use strict';
  const BIG = 25e6;          // ภาพเกินกี่พิกเซลจึงใช้วิธีนี้ (และให้ pdf.js ข้ามภาพนี้)
  const OUT_MAX = 12e6;      // ขนาดผลลัพธ์สูงสุด (พิกเซล)

  /* ตรวจคร่าว ๆ จากข้อความในไฟล์ ว่าน่าจะมีภาพใหญ่ไหม */
  function maybeBig(bytes) {
    const s = new TextDecoder('latin1').decode(bytes);
    if (/\/ObjStm/.test(s)) return true; // พจนานุกรมอาจถูกบีบอัด ต้องตรวจละเอียด
    const re = /<<[^<>]*\/Subtype\s*\/Image[^<>]*>>/g; let m;
    while ((m = re.exec(s))) {
      const w = +(m[0].match(/\/Width\s+(\d+)/) || [])[1], h = +(m[0].match(/\/Height\s+(\d+)/) || [])[1];
      if (w * h > BIG) return true;
    }
    return false;
  }

  const N = n => PDFLib.PDFName.of(n);
  function num(o) { return o && typeof o.asNumber === 'function' ? o.asNumber() : (o && o.numberValue) ?? NaN; }
  function nameOf(o) { return o && o.constructor && o.constructor.name === 'PDFName' ? o.toString() : (o && o.asString ? null : String(o || '')); }

  async function inflate(bytes) {
    const st = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(st).arrayBuffer());
  }
  function strBytes(o) {
    if (!o) return null;
    if (o.asBytes) return o.asBytes();                       // PDFString / PDFHexString
    if (o.decodeText) { const t = o.value || ''; return Uint8Array.from(t, c => c.charCodeAt(0)); }
    return null;
  }

  /* อ่านปริภูมิสี: คืน {comps, toRGB(srcRow, x) } */
  async function colorSpace(ctx, cs) {
    if (cs instanceof PDFLib.PDFRef) cs = ctx.lookup(cs);
    const nm = cs && cs.constructor.name === 'PDFName' ? cs.toString() : null;
    if (nm === '/DeviceGray' || nm === '/CalGray' || nm === '/G') return { comps: 1, kind: 'gray' };
    if (nm === '/DeviceRGB' || nm === '/CalRGB' || nm === '/RGB') return { comps: 3, kind: 'rgb' };
    if (nm === '/DeviceCMYK' || nm === '/CMYK') return { comps: 4, kind: 'cmyk' };
    if (cs && cs.constructor.name === 'PDFArray') {
      const first = cs.get(0).toString();
      if (first === '/ICCBased') {
        const st = ctx.lookup(cs.get(1)); const n = num(st.dict.get(N('N')));
        return n === 1 ? { comps: 1, kind: 'gray' } : n === 4 ? { comps: 4, kind: 'cmyk' } : { comps: 3, kind: 'rgb' };
      }
      if (first === '/Indexed' || first === '/I') {
        const base = await colorSpace(ctx, cs.get(1)), hival = num(cs.get(2));
        let lk = cs.get(3); if (lk instanceof PDFLib.PDFRef) lk = ctx.lookup(lk);
        let bytes = strBytes(lk);
        if (!bytes && lk && lk.contents) {
          const f = lk.dict.get(N('Filter')); bytes = f ? await inflate(lk.contents) : lk.contents;
        }
        if (!bytes) throw new Error('palette');
        const pal = new Uint8Array((hival + 1) * 3);
        for (let i = 0; i <= hival; i++) {
          const o = i * base.comps;
          if (base.kind === 'gray') pal[i * 3] = pal[i * 3 + 1] = pal[i * 3 + 2] = bytes[o];
          else if (base.kind === 'rgb') { pal[i * 3] = bytes[o]; pal[i * 3 + 1] = bytes[o + 1]; pal[i * 3 + 2] = bytes[o + 2]; }
          else { const k = bytes[o + 3]; pal[i * 3] = 255 - Math.min(255, bytes[o] + k); pal[i * 3 + 1] = 255 - Math.min(255, bytes[o + 1] + k); pal[i * 3 + 2] = 255 - Math.min(255, bytes[o + 2] + k); }
        }
        return { comps: 1, kind: 'indexed', pal };
      }
    }
    throw new Error('colorspace ' + cs);
  }

  /* หาภาพที่ใหญ่ที่สุดในไฟล์ */
  function biggestImage(doc) {
    let best = null;
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFLib.PDFRawStream)) continue;
      const d = obj.dict; if (String(d.get(N('Subtype'))) !== '/Image') continue;
      const w = num(d.get(N('Width'))), h = num(d.get(N('Height')));
      if (!best || w * h > best.w * best.h) best = { obj, w, h };
    }
    return best;
  }

  /*
   * คืน canvas ภาพย่อ หรือ null ถ้าไฟล์นี้ไม่มีภาพใหญ่
   * ใช้ได้เฉพาะ PDF หน้าเดียวที่ภาพเต็มหน้า (ลักษณะ chart สแกน)
   */
  async function decode(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (!maybeBig(bytes)) return null;
    const doc = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    if (doc.getPageCount() !== 1) return null;
    const im = biggestImage(doc);
    if (!im || im.w * im.h <= BIG) return null;
    const d = im.obj.dict;
    let filt = d.get(N('Filter')); if (filt && filt.constructor.name === 'PDFArray') filt = filt.size() === 1 ? filt.get(0) : null;
    const fname = filt ? filt.toString() : '';
    if (fname === '/DCTDecode') return decodeJpeg(im);
    if (fname !== '/FlateDecode' && fname !== '/Fl') throw new Error('filter ' + fname);
    const bpc = num(d.get(N('BitsPerComponent'))) || 8;
    const isMask = String(d.get(N('ImageMask'))) === 'true';
    const cs = isMask ? { comps: 1, kind: 'gray' } : await colorSpace(doc.context, d.get(N('ColorSpace')));
    let invert = false; const dec = d.get(N('Decode'));
    if (dec && cs.kind !== 'indexed' && num(dec.get(0)) > num(dec.get(1))) invert = true;
    if (isMask) invert = !invert; // ImageMask: 0 = วาด (ดำ)
    let pred = 1, colors = cs.comps, cols = im.w;
    let dp = d.get(N('DecodeParms')); if (dp instanceof PDFLib.PDFRef) dp = doc.context.lookup(dp);
    if (dp && dp.get) { pred = num(dp.get(N('Predictor'))) || 1; colors = num(dp.get(N('Colors'))) || colors; cols = num(dp.get(N('Columns'))) || cols; }
    if (bpc !== 8 && bpc !== 1) throw new Error('bpc ' + bpc);
    return await downsample(im.obj.contents, im.w, im.h, bpc, cs, invert, pred);
  }

  async function decodeJpeg(im) {
    const k = Math.ceil(Math.sqrt(im.w * im.h / OUT_MAX));
    const bmp = await createImageBitmap(new Blob([im.obj.contents], { type: 'image/jpeg' }),
      { resizeWidth: Math.ceil(im.w / k), resizeHeight: Math.ceil(im.h / k), resizeQuality: 'high' });
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0); return c;
  }

  async function downsample(compressed, W, H, bpc, cs, invert, pred) {
    const k = Math.max(1, Math.ceil(Math.sqrt(W * H / OUT_MAX)));
    const ow = Math.ceil(W / k), oh = Math.ceil(H / k);
    const comps = cs.comps, bpp = Math.max(1, (comps * bpc) >> 3);
    const rowBytes = Math.ceil(W * comps * bpc / 8), png = pred >= 10, stride = rowBytes + (png ? 1 : 0);
    const canvas = document.createElement('canvas'); canvas.width = ow; canvas.height = oh;
    const cx = canvas.getContext('2d'), img = cx.createImageData(ow, oh), out = img.data;
    const sum = new Float64Array(ow * 3), cnt = new Uint32Array(ow);
    let row = new Uint8Array(rowBytes), prev = new Uint8Array(rowBytes);
    const pal = cs.pal;
    let y = 0, fill = 0, carry = new Uint8Array(stride);
    const flushRow = (oy) => {
      for (let x = 0; x < ow; x++) {
        const c = cnt[x] || 1, o = (oy * ow + x) * 4;
        out[o] = sum[x * 3] / c; out[o + 1] = sum[x * 3 + 1] / c; out[o + 2] = sum[x * 3 + 2] / c; out[o + 3] = 255;
      }
      sum.fill(0); cnt.fill(0);
    };
    const addRow = () => {
      for (let x = 0; x < W; x++) {
        let r, g, b;
        if (bpc === 1) { const v = (row[x >> 3] >> (7 - (x & 7))) & 1; r = g = b = (invert ? 1 - v : v) * 255; }
        else if (cs.kind === 'indexed') { const i = row[x] * 3; r = pal[i]; g = pal[i + 1]; b = pal[i + 2]; }
        else if (comps === 1) { r = g = b = invert ? 255 - row[x] : row[x]; }
        else if (comps === 3) { const i = x * 3; r = row[i]; g = row[i + 1]; b = row[i + 2]; }
        else { const i = x * 4, kk = row[i + 3]; r = 255 - Math.min(255, row[i] + kk); g = 255 - Math.min(255, row[i + 1] + kk); b = 255 - Math.min(255, row[i + 2] + kk); }
        const ox = (x / k) | 0; sum[ox * 3] += r; sum[ox * 3 + 1] += g; sum[ox * 3 + 2] += b; cnt[ox]++;
      }
      y++;
      if (y % k === 0 || y === H) flushRow(Math.ceil(y / k) - 1);
    };
    const unpredict = (line) => { // PNG predictor (แถวละ 1 ไบต์บอกชนิด)
      const t = line[0];
      for (let i = 0; i < rowBytes; i++) {
        const raw = line[i + 1], a = i >= bpp ? row[i - bpp] : 0, up = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        let v;
        if (t === 0) v = raw; else if (t === 1) v = raw + a; else if (t === 2) v = raw + up;
        else if (t === 3) v = raw + ((a + up) >> 1);
        else { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v = raw + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c); }
        row[i] = v & 255;
      }
    };
    const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    let t0 = performance.now();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      let p = 0;
      while (p < value.length && y < H) {
        const take = Math.min(stride - fill, value.length - p);
        carry.set(value.subarray(p, p + take), fill); fill += take; p += take;
        if (fill === stride) {
          if (png) { unpredict(carry); addRow(); const tmp = prev; prev = row; row = tmp; }
          else { row.set(carry.subarray(0, rowBytes)); addRow(); }
          fill = 0;
        }
      }
      if (performance.now() - t0 > 40) { await new Promise(r => setTimeout(r)); t0 = performance.now(); } // ไม่ให้หน้าจอค้าง
    }
    cx.putImageData(img, 0, 0);
    return canvas;
  }

  window.BigImage = { BIG, maybeBig, decode };
})();
