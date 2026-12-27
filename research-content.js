// Shows a piece of research as part of the page: the words of a Google Doc or a GitHub page, or the pages of
// a PDF, without the other site's buttons and menus around them. Sites that can't be read this way are shown
// in a frame. Used by the research reader in app.js: ResearchContent.show(box, { link, pdf, title }).
window.ResearchContent = (function () {
  'use strict';
  var PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';
  var GITHUB_API = 'https://api.github.com/repos/';

  function make(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function parseUrl(href, base) { try { return new URL(href, base); } catch (e) { return null; } }
  function hostOf(href) { var u = parseUrl(href); return u ? u.hostname.replace(/^www\./, '') : ''; }

  // ---- Working out what a link is ----
  // Returns { load: 'gdoc' | 'pdf' | 'github' | 'text' | 'image' | '', src, frame, kind }.
  // `load` is read and shown as part of the page; `frame` is the address to show in a frame if that fails.
  function describe(href) {
    var u = parseUrl(href);
    if (!u) return null;
    var host = u.hostname.replace(/^www\./, '');
    var path = u.pathname;
    var m;
    if (host === location.hostname) return null; // never put this site inside itself
    if (host === 'docs.google.com') {
      if ((m = path.match(/^\/(document|presentation|spreadsheets|forms)\/d\/e\/([\w-]+)/))) {
        var published = 'https://docs.google.com/' + m[1] + '/d/e/' + m[2];
        if (m[1] === 'forms') return { frame: published + '/viewform?embedded=true', kind: 'doc' };
        if (m[1] === 'presentation') return { frame: published + '/embed?start=false', kind: 'slides' };
        return { frame: published + (m[1] === 'document' ? '/pub?embedded=true' : '/pubhtml?widget=true'), kind: 'doc' };
      }
      if ((m = path.match(/^\/(document|presentation|spreadsheets)\/(?:u\/\d+\/)?d\/([\w-]+)/))) {
        var file = 'https://docs.google.com/' + m[1] + '/d/' + m[2];
        if (m[1] === 'document') return { load: 'gdoc', src: file + '/export?format=html', frame: file + '/preview', kind: 'doc' };
        if (m[1] === 'presentation') return { load: 'pdf', src: file + '/export/pdf', frame: file + '/embed?start=false', kind: 'slides' };
        return { load: 'pdf', src: file + '/export?format=pdf', frame: file + '/preview', kind: 'doc' };
      }
    }
    if (host === 'drive.google.com' && (m = path.match(/^\/file\/(?:u\/\d+\/)?d\/([\w-]+)/))) {
      return { frame: 'https://drive.google.com/file/d/' + m[1] + '/preview', kind: 'doc' };
    }
    var video = null;
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      video = u.searchParams.get('v') || ((m = path.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)) && m[1]);
    } else if (host === 'youtu.be') {
      video = path.slice(1).split('/')[0];
    }
    if (video) return { frame: 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(video), kind: 'video' };
    if (host === 'vimeo.com' && (m = path.match(/^\/(\d+)/))) return { frame: 'https://player.vimeo.com/video/' + m[1], kind: 'video' };
    if (host === 'canva.com' && (m = path.match(/^\/design\/([\w-]+)(?:\/([\w-]+))?/))) {
      return { frame: 'https://www.canva.com/design/' + m[1] + (m[2] && !/^(view|edit|watch)$/.test(m[2]) ? '/' + m[2] : '') + '/view?embed', kind: 'slides' };
    }
    if (host === 'github.com') return describeGithub(path);
    if (/\.pdf$/i.test(path)) return pdfFrom(href);
    if (/\.(png|jpe?g|gif|webp|svg)$/i.test(path)) return { load: 'image', src: href, kind: 'image' };
    return { frame: href, kind: 'page' };
  }
  function pdfFrom(src) {
    return { load: 'pdf', src: src, frame: 'https://docs.google.com/viewer?embedded=true&url=' + encodeURIComponent(src), kind: 'doc' };
  }
  function describeGithub(path) {
    var m = path.match(/^\/([\w.-]+)\/([\w.-]+)(?:\/(blob|tree|raw)\/([^/]+)(?:\/(.*))?)?\/?$/);
    if (!m) return { kind: 'closed' }; // GitHub never allows its pages in a frame
    var repo = m[1] + '/' + m[2].replace(/\.git$/, '');
    var ref = m[4] || 'HEAD';
    var file = (m[5] || '').replace(/\/$/, '');
    var raw = 'https://raw.githubusercontent.com/' + repo + '/' + ref + '/';
    var folder = m[3] === 'tree' ? (file ? file + '/' : '') : file.replace(/[^/]*$/, '');
    var query = m[4] ? '?ref=' + ref : '';
    if (!m[3] || m[3] === 'tree') {
      // A project (or a folder in one): its read-me page.
      return { load: 'github', src: GITHUB_API + repo + '/readme' + (file ? '/' + file : '') + query, base: raw + folder, kind: 'closed' };
    }
    if (/\.pdf$/i.test(file)) return pdfFrom(raw + file);
    if (/\.(png|jpe?g|gif|webp|svg)$/i.test(file)) return { load: 'image', src: raw + file, kind: 'image' };
    if (/\.(md|markdown|rst|adoc|org)$/i.test(file)) {
      return { load: 'github', src: GITHUB_API + repo + '/contents/' + file + query, base: raw + folder, kind: 'closed' };
    }
    if (/\.(docx?|pptx?|xlsx?|zip|ipynb|mp4|mov|mp3)$/i.test(file)) return { kind: 'closed' };
    return { load: 'text', src: raw + file, kind: 'closed' };
  }

  // ---- Rebuilding a page's words safely ----
  // Only the tags below are copied, with only the attributes set here. Nothing from the other site can run.
  var KEEP = { UL: 1, OL: 1, LI: 1, TABLE: 1, THEAD: 1, TBODY: 1, TR: 1, BLOCKQUOTE: 1, B: 1, STRONG: 1, I: 1, EM: 1, U: 1, S: 1, DEL: 1,
    SUP: 1, SUB: 1, CODE: 1, KBD: 1 };
  var DROP = { SCRIPT: 1, STYLE: 1, TITLE: 1, META: 1, LINK: 1, HEAD: 1, IFRAME: 1, OBJECT: 1, EMBED: 1, SVG: 1, MATH: 1, FORM: 1, INPUT: 1,
    BUTTON: 1, SELECT: 1, TEXTAREA: 1, TEMPLATE: 1, NOSCRIPT: 1, VIDEO: 1, AUDIO: 1, CANVAS: 1 };
  // The research's title is an h2, so headings inside it start at h3.
  var HEADINGS = { H1: 'h3', H2: 'h4', H3: 'h5', H4: 'h6', H5: 'h6', H6: 'h6' };

  // Google Docs keeps bold, italics and so on in a style sheet: read the few things that matter from it.
  function readStyles(doc) {
    var map = {};
    Array.prototype.forEach.call(doc.querySelectorAll('style'), function (s) {
      var re = /\.([\w-]+)\s*\{([^}]*)\}/g;
      var m;
      while ((m = re.exec(s.textContent))) map[m[1]] = (map[m[1]] || '') + ';' + m[2];
    });
    return map;
  }
  function styleOf(el, map) {
    var css = '';
    Array.prototype.forEach.call(el.classList || [], function (c) { if (map[c]) css += ';' + map[c]; });
    css += ';' + (el.getAttribute('style') || '');
    var get = function (name) {
      var all = css.match(new RegExp('(?:^|;)\\s*' + name + '\\s*:\\s*([^;]+)', 'gi'));
      return all ? all[all.length - 1].split(':').slice(1).join(':').trim().toLowerCase() : '';
    };
    var weight = get('font-weight');
    var line = get('text-decoration');
    var up = get('vertical-align');
    return {
      bold: weight === 'bold' || parseInt(weight, 10) >= 600,
      italic: get('font-style') === 'italic',
      underline: /underline/.test(line),
      strike: /line-through/.test(line),
      raise: up === 'super' ? 'sup' : up === 'sub' ? 'sub' : '',
      align: get('text-align'),
      size: parseFloat(get('font-size')) || 0,
      width: /px$/.test(get('width')) ? parseFloat(get('width')) : 0
    };
  }
  function same(a, b) {
    var plain = function (t) { return (t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); };
    return !!plain(a) && plain(a) === plain(b);
  }

  function rebuild(doc, opts) {
    var map = readStyles(doc);
    var out = make('div', 'art-doc');

    function children(src, to, ctx) { Array.prototype.forEach.call(src.childNodes, function (n) { copy(n, to, ctx); }); }
    function hasContent(el) { return !!el.textContent.trim() || !!el.querySelector('img'); }
    function biggestText(el) {
      var size = 0;
      Array.prototype.forEach.call(el.querySelectorAll('span'), function (s) {
        if (s.textContent.trim()) size = Math.max(size, styleOf(s, map).size);
      });
      return size;
    }
    function sizeBeside(el, way) {
      do { el = el[way]; } while (el && !hasContent(el));
      return el && el.tagName === 'P' ? biggestText(el) : 0;
    }
    // The size most of the words are in.
    var usual = (function () {
      var count = {};
      Array.prototype.forEach.call(doc.querySelectorAll('p span, li span'), function (s) {
        var size = styleOf(s, map).size;
        size = size || 11; // Google leaves the size out when it is the normal one
        count[size] = (count[size] || 0) + s.textContent.length;
      });
      return Number(Object.keys(count).sort(function (a, b) { return count[b] - count[a]; })[0]) || 11;
    })();
    function copy(node, to, ctx) {
      if (node.nodeType === 3) { to.appendChild(document.createTextNode(node.nodeValue)); return; }
      if (node.nodeType !== 1) return;
      var tag = node.tagName.toUpperCase();
      if (DROP[tag]) return;
      // Comments left on a Google Doc aren't part of the research.
      if (node.querySelector(':scope > a[href^="#cmnt"]') && tag === 'SUP') return;
      if ((tag === 'DIV' || tag === 'P') && node.querySelector('a[href^="#cmnt_ref"]')) return;

      var css = styleOf(node, map);
      var el;
      if (tag === 'BR') { to.appendChild(make('br')); return; }
      if (tag === 'HR') { if (!/display:\s*none/.test(node.getAttribute('style') || '')) to.appendChild(make('hr')); return; } // hidden ones are page breaks
      if (tag === 'IMG') { picture(node, css, to); return; }
      if (tag === 'PRE') { if (node.textContent.trim()) to.appendChild(make('pre', 'art-code', node.textContent)); return; }
      if (tag === 'A') { link(node, to, ctx); return; }

      var heading = HEADINGS[tag];
      if (tag === 'P' && node.classList.contains('title')) heading = 'h3';
      else if (tag === 'P' && !ctx.inList && node.textContent.length < 140 && node.textContent.trim()) {
        // Text bigger than the rest, typed as a heading without using Google's heading style.
        // Several big lines in a row are just big text.
        var size = biggestText(node);
        if (size === sizeBeside(node, 'previousElementSibling') || size === sizeBeside(node, 'nextElementSibling')) size = 0;
        if (size >= usual * 1.7) heading = 'h3'; else if (size >= usual * 1.25) heading = 'h4';
      }
      if (heading || tag === 'P' || tag === 'SUMMARY') {
        if (!hasContent(node)) return;
        el = make(heading || 'p');
        if (/^(center|right)$/.test(css.align) || node.getAttribute('align') === 'center') el.classList.add('to-' + (css.align || 'center'));
        to.appendChild(el);
        children(node, el, { heading: !!heading, inList: ctx.inList });
        return;
      }
      if (tag === 'TD' || tag === 'TH') {
        el = make(tag.toLowerCase());
        ['colspan', 'rowspan'].forEach(function (a) {
          var n = parseInt(node.getAttribute(a), 10);
          if (n > 1 && n <= 50) el.setAttribute(a, n);
        });
        to.appendChild(el);
        children(node, el, { inList: true });
        return;
      }
      if (KEEP[tag]) {
        if (!hasContent(node) && tag !== 'TR') return;
        el = make(tag.toLowerCase());
        if (tag === 'OL') { var from = parseInt(node.getAttribute('start'), 10); if (from > 1) el.start = from; }
        if (tag === 'UL' || tag === 'OL') {
          // Google writes lists inside lists as separate lists with a level number.
          var level = (node.className.match(/lst-kix_\w+-(\d)/) || [])[1];
          if (level > 0) el.style.marginLeft = Math.min(level, 5) * 1.5 + 'rem';
        }
        if (tag === 'TABLE') { var scroller = make('div', 'art-table'); scroller.appendChild(el); to.appendChild(scroller); }
        else to.appendChild(el);
        children(node, el, { heading: ctx.heading, inList: ctx.inList || /^(LI|TABLE|UL|OL)$/.test(tag) });
        return;
      }
      // Everything else (spans, divs, sections) is only a wrapper: keep what's inside, and its bold or italics.
      var inner = to;
      var wrap = function (t) { var w = make(t); inner.appendChild(w); inner = w; };
      if (node.textContent.trim()) {
        if (css.bold && !ctx.heading) wrap('strong');
        if (css.italic) wrap('em');
        if (css.underline && !ctx.link && !node.querySelector('a')) wrap('u');
        if (css.strike) wrap('s');
        if (css.raise) wrap(css.raise);
      }
      children(node, inner, ctx);
    }
    function link(node, to, ctx) {
      if (!hasContent(node)) return;
      var href = node.getAttribute('href') || '';
      var u = /^#/.test(href) ? null : parseUrl(href, opts.linkBase || opts.base);
      // Google sends links through its own address first: go straight to the real one.
      if (u && /(^|\.)google\.com$/.test(u.hostname) && u.pathname === '/url' && u.searchParams.get('q')) u = parseUrl(u.searchParams.get('q'));
      if (!u || !/^(https?|mailto):$/.test(u.protocol)) { children(node, to, ctx); return; }
      var a = make('a');
      a.href = u.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      to.appendChild(a);
      children(node, a, { heading: ctx.heading, inList: ctx.inList, link: true });
    }
    function picture(node, css, to) {
      var src = node.getAttribute('src') || '';
      if (!/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src)) {
        var u = parseUrl(src, opts.base);
        if (!u || u.protocol !== 'https:') return;
        src = u.href;
      }
      var img = make('img', 'art-img');
      img.referrerPolicy = 'no-referrer';
      img.loading = 'lazy';
      img.alt = node.getAttribute('alt') || '';
      var width = css.width || parseInt(node.getAttribute('width'), 10);
      if (width > 0) img.style.width = 'min(100%, ' + Math.round(width) + 'px)';
      img.addEventListener('error', function () { img.remove(); });
      img.src = src;
      to.appendChild(img);
    }

    children(doc.body, out, {});
    // The title is already at the top of the page, so it isn't repeated.
    var first = out.querySelector('h3, h4, h5, h6, p');
    if (first && same(first.textContent, opts.title)) first.remove();
    return out;
  }

  // ---- Loading ----
  function get(url, headers) {
    return fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', headers: headers || {} }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res;
    });
  }
  function loadHtml(url, opts, headers) {
    return get(url, headers).then(function (res) { return res.text(); }).then(function (html) {
      var node = rebuild(new DOMParser().parseFromString(html, 'text/html'), opts);
      if (!node.textContent.trim() && !node.querySelector('img')) throw new Error('empty');
      return { node: node, text: function () { return Promise.resolve(readable(node)); } };
    });
  }
  // The words of a page with a break after each heading, paragraph and so on, for reading aloud.
  function readable(node) {
    return Array.prototype.map.call(node.querySelectorAll('h3, h4, h5, h6, p, li, td, th, .art-quote, figcaption'), function (el) {
      return el.querySelector('p, li') ? '' : el.textContent.trim();
    }).filter(Boolean).join('\n');
  }

  var pdfLibrary = null;
  function getPdfLibrary() {
    if (!pdfLibrary) {
      pdfLibrary = import(PDFJS + 'legacy/build/pdf.min.mjs').then(function (lib) {
        lib.GlobalWorkerOptions.workerSrc = PDFJS + 'legacy/build/pdf.worker.min.mjs';
        return lib;
      });
      pdfLibrary.catch(function () { pdfLibrary = null; });
    }
    return pdfLibrary;
  }
  function loadPdf(url, opts) {
    return Promise.all([getPdfLibrary(), get(url).then(function (res) { return res.arrayBuffer(); })]).then(function (got) {
      var lib = got[0];
      return lib.getDocument({
        data: got[1], isEvalSupported: false,
        cMapUrl: PDFJS + 'cmaps/', cMapPacked: true, standardFontDataUrl: PDFJS + 'standard_fonts/'
      }).promise.then(function (pdf) {
        return pdf.getPage(1).then(function (page) { return pdfPages(lib, pdf, page.getViewport({ scale: 1 }), opts); });
      });
    });
  }
  // Each page is drawn when it's about to scroll into view, and cleared again when it's far away.
  function pdfPages(lib, pdf, firstSize, opts) {
    var node = make('div', 'art-pdf');
    var pages = [];
    for (var i = 1; i <= pdf.numPages; i++) {
      var holder = make('div', 'art-page');
      holder.setAttribute('role', 'group');
      holder.setAttribute('aria-label', 'Page ' + i + ' of ' + pdf.numPages);
      holder.style.aspectRatio = firstSize.width + ' / ' + firstSize.height;
      node.appendChild(holder);
      pages.push({ n: i, holder: holder, task: null, shown: false, width: firstSize.width });
    }
    function draw(p) {
      if (p.shown) return;
      p.shown = true;
      pdf.getPage(p.n).then(function (page) {
        if (!p.shown) return;
        var size = page.getViewport({ scale: 1 });
        p.width = size.width;
        p.holder.style.aspectRatio = size.width + ' / ' + size.height;
        var wide = p.holder.clientWidth || 700;
        var sharp = Math.min(window.devicePixelRatio || 1, 2);
        var canvas = make('canvas');
        var viewport = page.getViewport({ scale: wide / size.width * sharp });
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        p.task = page.render({ canvasContext: canvas.getContext('2d'), viewport: viewport });
        return p.task.promise.then(function () {
          if (!p.shown) return;
          p.holder.textContent = '';
          p.holder.appendChild(canvas);
          // The words, invisible on top of the picture, so they can be selected and read by screen readers.
          var words = make('div', 'art-words');
          p.holder.appendChild(words);
          fit(p);
          return new lib.TextLayer({ textContentSource: page.streamTextContent(), container: words, viewport: size }).render();
        });
      }).catch(function (e) {
        // Scrolled away before it finished: it's drawn again when it comes back.
        if (e && e.name !== 'RenderingCancelledException' && window.console) console.warn('PDF page ' + p.n, e);
      });
    }
    function clear(p) {
      if (!p.shown) return;
      p.shown = false;
      if (p.task) p.task.cancel();
      p.task = null;
      p.holder.textContent = '';
    }
    function fit(p) { p.holder.style.setProperty('--scale-factor', p.holder.clientWidth / p.width); }

    var watcher = null;
    var resizer = null;
    return {
      node: node,
      // Started once the pages are on screen, because it needs to know what's scrolling.
      start: function () {
        var root = node.closest(opts.scroller || '.reader-dialog');
        watcher = new IntersectionObserver(function (list) {
          list.forEach(function (e) {
            var p = pages.filter(function (x) { return x.holder === e.target; })[0];
            if (!p) return;
            if (e.isIntersecting) draw(p); else clear(p);
          });
        }, { root: root, rootMargin: '1500px 0px' });
        resizer = new ResizeObserver(function () { pages.forEach(function (p) { if (p.shown) fit(p); }); });
        resizer.observe(node);
        pages.forEach(function (p) { watcher.observe(p.holder); });
      },
      stop: function () {
        if (watcher) watcher.disconnect();
        if (resizer) resizer.disconnect();
        pages.forEach(clear);
        pdf.destroy();
      },
      text: function () {
        return Promise.all(pages.map(function (p) {
          return pdf.getPage(p.n).then(function (page) { return page.getTextContent(); }).then(function (c) {
            return c.items.map(function (it) { return it.str + (it.hasEOL ? ' ' : ''); }).join('');
          });
        })).then(function (all) { return all.join('\n'); });
      }
    };
  }
  function loadText(url) {
    return get(url).then(function (res) { return res.text(); }).then(function (text) {
      if (text.indexOf('\u0000') >= 0) throw new Error('not text');
      var cut = text.length > 200000;
      return { node: make('pre', 'art-code', cut ? text.slice(0, 200000) + '\n…' : text), text: function () { return Promise.resolve(''); } };
    });
  }
  function loadImage(url) {
    return new Promise(function (ok, bad) {
      var img = make('img', 'art-img art-only');
      img.alt = 'The research';
      img.referrerPolicy = 'no-referrer';
      img.onload = function () { ok({ node: img, text: function () { return Promise.resolve(''); } }); };
      img.onerror = bad;
      img.src = url;
    });
  }
  function load(info, opts) {
    if (info.load === 'gdoc') return loadHtml(info.src, opts);
    if (info.load === 'github') {
      return loadHtml(info.src, { title: opts.title, base: info.base, linkBase: opts.link }, { Accept: 'application/vnd.github.html' });
    }
    if (info.load === 'pdf') return loadPdf(info.src, opts);
    if (info.load === 'text') return loadText(info.src);
    if (info.load === 'image') return loadImage(info.src);
    return Promise.reject(new Error('frame only'));
  }

  // ---- When the words can't be read: a frame, or a button to the site ----
  function frameFor(info, title) {
    var box = make('div', 'art-frame ' + info.kind);
    var frame = make('iframe');
    frame.src = info.frame;
    frame.title = title || 'The research';
    frame.referrerPolicy = 'no-referrer';
    // The page inside can run, but it can't take over this site.
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation allow-forms');
    frame.setAttribute('allow', 'fullscreen; picture-in-picture');
    frame.allowFullscreen = true;
    box.appendChild(frame);
    return box;
  }
  function outLink(href, cls, text) {
    var a = make('a', cls, text);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }
  function fallback(box, info, opts) {
    var href = opts.pdf || opts.link;
    if (info && info.frame) {
      box.appendChild(frameFor(info, opts.title));
      if (info.kind === 'doc' && !opts.pdf) {
        box.appendChild(make('p', 'art-note', 'If this is blank or asks you to sign in, its owner needs to share it as “Anyone with the link”.'));
      } else if (info.kind === 'page') {
        box.appendChild(make('p', 'art-note', 'If this is blank, ' + hostOf(href) + ' doesn’t let other sites show its pages.'));
      }
      return;
    }
    var card = make('div', 'art-closed');
    card.appendChild(make('p', null, 'This part of the research can only be read on ' + hostOf(href) + '.'));
    card.appendChild(outLink(href, 'btn btn-primary', 'Read it there ↗'));
    box.appendChild(card);
  }

  // Fills `box` with the research. Returns { stop, text }: stop() lets go of it; text() gives its words.
  function show(box, opts) {
    var info = opts.pdf ? pdfFrom(opts.pdf) : describe(opts.link);
    var loaded = null;
    var stopped = false;
    box.textContent = '';
    var ready;
    if (info && info.load) {
      var wait = make('p', 'art-loading', 'Opening the research…');
      wait.setAttribute('role', 'status');
      box.appendChild(wait);
      ready = load(info, opts).then(function (got) {
        if (stopped) { if (got.stop) got.stop(); return; }
        loaded = got;
        box.textContent = '';
        box.appendChild(got.node);
        if (got.start) got.start();
      }).catch(function (e) {
        if (stopped) return;
        if (window.console) console.info('Showing the research in a frame instead:', e && e.message);
        box.textContent = '';
        fallback(box, info, opts);
      });
    } else {
      fallback(box, info, opts);
      ready = Promise.resolve();
    }
    return {
      ready: ready,
      stop: function () { stopped = true; if (loaded && loaded.stop) loaded.stop(); box.textContent = ''; },
      text: function () { return ready.then(function () { return loaded ? loaded.text() : ''; }).catch(function () { return ''; }); },
      // A copy for printing; PDF pages are pictures of what's on screen, so they're left out.
      copy: function () { return loaded && !loaded.start ? loaded.node.cloneNode(true) : null; }
    };
  }

  return { show: show, describe: describe };
})();
