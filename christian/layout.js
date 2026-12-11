// Builds the slideshow steps from window.SLIDES (slides.js) and lays them out so that
// no photo overlaps another photo or a title. Runs before impress.js starts.
//
// Every photo is a frame at scale 1: the photo is PHOTO_H tall, its width follows its
// aspect ratio, and the frame adds FRAME_PAD on each side. A section is a block: its
// title on a row of its own at the top, then the photos packed into centered rows.
// The section's title step is sized and scaled to cover its whole block, so going to
// it shows the whole section with the title above the photos. Blocks are packed into
// rows the same way, and the closing step covers everything.
(function () {
    var PHOTO_H = 1000;        // rendered photo height (world units at scale 1)
    var FRAME_PAD = 40;        // .step padding around a photo
    var MIN_FRAME_W = 600;     // .step min-width
    var GAP = 120;             // space between photo frames
    var TITLE_GAP = 240;       // space between a title and its photos
    var BLOCK_GAP = 400;       // space between section footprints
    var TALLEST_SCREEN = 4 / 3; // narrowest screen shape we keep neighbours out of view on
    var VIEW_W = 1920, VIEW_H = 1080;  // what impress shows of one scale unit (its default size)
    var MARGIN = 1.08;         // breathing room around a block in its overview
    var PILL = { w: 640, h: 160 };            // section title box (CSS px)
    var CLOSING_PILL = { w: 1700, h: 480 };    // closing message box (CSS px)
    var CLOSING_SPACE = 150;   // extra room under the closing box, keeping it further from the sections
    var INTRO = { w: 800, h: 640, scale: 10 };

    var data = window.SLIDES;
    var root = document.getElementById('impress');
    var intro = document.getElementById('intro');
    var closing = document.getElementById('closing');

    function frameSize(item) {
        var w = item.w, h = item.h;
        if (!w || !h) { console.warn('slides.js: missing w/h for', item.name, '- assuming 4:3'); w = 4; h = 3; }
        var photoW = Math.round(PHOTO_H * w / h);
        return { photoW: photoW, w: Math.max(MIN_FRAME_W, photoW + 2 * FRAME_PAD), h: PHOTO_H + 2 * FRAME_PAD };
    }

    // Packs boxes {w, h} into centered rows no wider than maxW; returns rows with
    // positions relative to the top-left of the packed area, plus its size.
    function packRows(boxes, maxW, gap) {
        var rows = [], row = null;
        boxes.forEach(function (b) {
            if (!row || (row.w + gap + b.w > maxW && row.boxes.length)) {
                row = { boxes: [], w: -gap, h: 0 };
                rows.push(row);
            }
            row.boxes.push(b);
            row.w += gap + b.w;
            row.h = Math.max(row.h, b.h);
        });
        var width = Math.max.apply(null, rows.map(function (r) { return r.w; }));
        var y = 0;
        rows.forEach(function (r) {
            var x = (width - r.w) / 2;
            r.boxes.forEach(function (b) {
                b.cx = x + b.w / 2;
                b.cy = y + r.h / 2;
                x += b.w + gap;
            });
            y += r.h + gap;
        });
        return { w: width, h: y - gap };
    }

    // Packs boxes under a title pill, trying row widths from one column to one row and
    // keeping the one whose overview needs the smallest scale (largest photos on screen).
    function bestPack(boxes, gap, pill) {
        var widest = Math.max.apply(null, boxes.map(function (b) { return b.w; }));
        var total = boxes.reduce(function (a, b) { return a + b.w + gap; }, 0);
        var best = null;
        for (var i = 0; i <= 80; i++) {
            var maxW = widest + (total - widest) * i / 80;
            var packed = packRows(boxes, maxW, gap);
            var block = blockFor(pill, packed.w, packed.h);
            if (!best || block.scale < best.block.scale - 1e-9) {
                best = { maxW: maxW, packed: packed, block: block };
            }
        }
        packRows(boxes, best.maxW, gap);   // re-apply the winning positions
        return best;
    }

    // Lays out a block: a title pill of `pill` CSS size on top, then the content
    // (already packed, size contentW x contentH). Returns the overview scale and size.
    function blockFor(pill, contentW, contentH) {
        // The overview at scale s must show the whole block:
        //   VIEW_W*s >= MARGIN*max(contentW, pill.w*s)
        //   VIEW_H*s >= MARGIN*(pill.h*s + TITLE_GAP + contentH)
        var s = Math.max(MARGIN * contentW / VIEW_W,
                         MARGIN * (TITLE_GAP + contentH) / (VIEW_H - MARGIN * pill.h), 1);
        var w = Math.max(contentW, pill.w * s);
        return { scale: s, w: w, h: pill.h * s + TITLE_GAP + contentH, pillH: pill.h * s };
    }

    function setPos(el, x, y, scale) {
        el.setAttribute('data-x', Math.round(x));
        el.setAttribute('data-y', Math.round(y));
        el.setAttribute('data-z', 0);
        el.setAttribute('data-scale', +scale.toFixed(3));
    }

    function overviewStep(el, block, pill, html) {
        // Transparent step covering the block, with the title pill at its top.
        el.classList.add('step', 'overview-step');
        el.style.width = (block.w / block.scale) + 'px';
        el.style.height = (block.h / block.scale) + 'px';
        el.innerHTML = '<div class="section-title" style="width:' + pill.w + 'px;height:' + pill.h + 'px">' + html + '</div>';
    }

    // 1. Each section: frames packed under its title.
    var blocks = data.sections.map(function (sec, k) {
        var frames = sec.items.map(function (item) {
            var f = frameSize(item);
            f.item = item;
            return f;
        });
        var best = bestPack(frames, GAP, sec.title ? PILL : { w: 0, h: 0 });
        var b = best.block;
        b.sec = sec; b.k = k + 1; b.frames = frames; b.grid = best.packed;
        // Footprint: the area its overview shows on screens from 16:9 to 4:3, so that neighbouring
        // sections stay out of view. The block sits centered in it.
        b.fw = Math.max(b.w, VIEW_W * b.scale);
        b.fh = Math.max(b.h, VIEW_W * b.scale / TALLEST_SCREEN);
        return b;
    });

    // 2. The intro and the sections, packed into rows of blocks.
    var introBox = { w: INTRO.w * INTRO.scale, h: INTRO.h * INTRO.scale };
    introBox.fw = introBox.w; introBox.fh = introBox.h;
    var feet = [introBox].concat(blocks).map(function (b) { return { w: b.fw, h: b.fh, of: b }; });
    var canvasBest = bestPack(feet, BLOCK_GAP, { w: CLOSING_PILL.w, h: CLOSING_PILL.h + CLOSING_SPACE });
    var canvas = canvasBest.packed, closingBlock = canvasBest.block;
    feet.forEach(function (f) { f.of.cx = f.cx; f.of.cy = f.cy; });
    var top = closingBlock.pillH + TITLE_GAP;   // the canvas sits under the closing message

    // 3. Create the steps.
    setPos(intro, introBox.cx, top + introBox.cy, INTRO.scale);
    intro.style.width = INTRO.w + 'px';
    intro.style.height = INTRO.h + 'px';
    intro.setAttribute('data-rotate-y', 0);

    blocks.forEach(function (b) {
        var left = b.cx - b.w / 2, blockTop = top + b.cy - b.h / 2;
        if (b.sec.title) {
            var title = document.createElement('div');
            title.id = 'step' + b.k;
            overviewStep(title, b, PILL, '<h1>' + b.sec.title + '</h1>' + (b.sec.subtitle ? '<p>' + b.sec.subtitle + '</p>' : ''));
            title.setAttribute('data-section', b.sec.folder);
            setPos(title, b.cx, top + b.cy, b.scale);
            root.insertBefore(title, closing);
        }

        var gridLeft = left + (b.w - b.grid.w) / 2, gridTop = blockTop + b.pillH + TITLE_GAP;
        b.frames.forEach(function (f, i) {
            var step = document.createElement('div');
            step.id = 'step' + b.k + '.' + (i + 1);
            step.className = 'step photo-step';
            step.setAttribute('data-section', b.sec.folder);
            step.setAttribute('data-folder', b.sec.folder);
            step.setAttribute(f.item.video ? 'data-video-name' : 'data-image-name', f.item.name);
            if (f.item.loop) step.setAttribute('data-loop', '');
            if (f.item.bw) step.classList.add('bw-fade');
            step.setAttribute('data-height', PHOTO_H);
            step.setAttribute('data-width', f.photoW);
            setPos(step, gridLeft + f.cx, gridTop + f.cy, 1);
            root.insertBefore(step, closing);
        });
    });

    // The computed layout, for checking it in the browser console.
    window.SLIDE_LAYOUT = blocks.map(function (b) {
        return { section: b.sec.folder, x: b.cx, y: top + b.cy, w: b.w, h: b.h, fw: b.fw, fh: b.fh, scale: b.scale };
    });

    overviewStep(closing, closingBlock, CLOSING_PILL, closing.innerHTML);
    setPos(closing, canvas.w / 2, closingBlock.h / 2, closingBlock.scale);
})();
