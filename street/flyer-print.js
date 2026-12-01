// All positions are in the 800 × 1040 reference print. The same renderer drives
// the on-paper editor and the published image, including its ink and paper wear.
const flyerPrint = (() => {
  const fields = [
    {id:"lead", label:"첫 줄", hint:"첫 한마디!", box:[10,4,777,137], ink:0, minRatio:.42},
    {id:"emphasis", label:"강조할 말", hint:"내 주특기", box:[7,145,784,158], ink:1, minRatio:.42},
    {id:"hook", label:"마지막 한마디", hint:"맡겨보시죠?", box:[10,309,782,181], ink:0, minRatio:.42},
    {id:"role", label:"전문 분야", hint:"내 전문 분야", box:[284,505,495,72], ink:2, minRatio:.36},
    {id:"pitch", label:"한 줄 소개", hint:"나를 뽑아야 하는 이유!", box:[280,594,504,43], ink:3, minRatio:.33},
    {id:"career", label:"경력과 특기", hint:"주요 경력\n맡았던 일\n잘하는 기술\n나의 성과", box:[442,654,344,218], ink:1, rows:4, minRatio:.36},
    {id:"name", label:"이름", hint:"내 이름", box:[24,922,731,108], ink:4, minRatio:.27}
  ];
  const portrait = {x:8,y:496,w:261,h:366};
  const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("ko",{granularity:"grapheme"}) : null;
  const lettersOf = value => segmenter ? Array.from(segmenter.segment(value),s=>s.segment) : Array.from(value);
  const canvas = (w,h) => Object.assign(document.createElement("canvas"),{width:w,height:h});
  const mask = canvas(800,1040), pen = mask.getContext("2d");
  const inks = [], glyphCache = new Map();
  let plate, atlas;
  function load(src) {
    return new Promise((resolve,reject) => {
      const img = new Image(); img.onload=()=>resolve(img); img.onerror=reject; img.src=src;
    });
  }
  const ready = Promise.all([load(flyerPlate.plate), load(flyerPlate.inks), load(flyerPlate.letters),
    document.fonts.load("128px FlyerInk","한")]).then(([paper,samples,letterImage])=>{
    plate=paper; atlas=letterImage;
    for (let i=0;i<5;i++) {
      const tile=canvas(80,80), ct=tile.getContext("2d");
      ct.drawImage(samples,0,i*80,80,80,0,0,80,80);
      inks.push(pen.createPattern(tile,"repeat"));
    }
  });

  function glyph(char) {
    if (glyphCache.has(char)) return glyphCache.get(char);
    const sprite=flyerPlate.glyphs[char];
    pen.font='128px FlyerInk, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
    const m=pen.measureText(char);
    const em=pen.measureText("한");
    const ratio=100/(em.actualBoundingBoxAscent+em.actualBoundingBoxDescent);
    const width = char===" " ? 24 : Math.max(7,(m.actualBoundingBoxLeft+m.actualBoundingBoxRight)*ratio);
    const g={char, sprite, width, ratio, left:m.actualBoundingBoxLeft, baseline:em.actualBoundingBoxAscent};
    glyphCache.set(char,g);
    return g;
  }

  function layout(field, value) {
    let offset=0;
    const glyphs=lettersOf(value).map(char=>{
      const unit={...glyph(char),start:offset}; offset+=char.length; unit.end=offset; return unit;
    });
    const [x,y,w,h]=field.box, minRows=field.rows || 1;
    const gap=Math.max(2,Math.min(6,8-glyphs.length*.16));
    const capacity=w/(h/minRows*field.minRatio)*100;
    let line=[],units=0,start=0;
    const lines=[];
    function flush(end) {
      lines.push({glyphs:line,start,end,units:Math.max(1,units-gap)});
      line=[]; units=0; start=end;
    }
    for(const g of glyphs) {
      if(g.char==="\n") { flush(g.start); start=g.end; continue; }
      if(line.length && units+g.width>capacity) flush(g.start);
      line.push(g); units+=g.width+gap;
    }
    flush(value.length);
    const rowHeight=h/Math.max(minRows,lines.length);
    const inkH=rowHeight*(minRows>1 ? .80 : lines.length>1 ? .88 : .99);
    const widest=Math.max(...lines.map(l=>l.units));
    for (const [i,l] of lines.entries()) {
      const sx=field.rows ? Math.min(w/l.units,inkH*.016) : w/widest;
      const naturalWidth=l.units*sx;
      l.x=field.rows ? x+w-naturalWidth : x;
      l.y=y+i*rowHeight+(field.rows ? 0 : (rowHeight-inkH)/2);
      l.h=inkH; l.edges=[l.x];
      let cursor=l.x;
      for(const g of l.glyphs) {
        g.x=cursor; g.w=g.width*sx; cursor+=(g.width+gap)*sx; l.edges.push(cursor);
      }
      l.edges[l.edges.length-1]=l.x+naturalWidth;
    }
    return lines;
  }

  function paintGlyph(g,y,height) {
    if(!g.char.trim()) return;
    if(g.sprite) {
      pen.drawImage(atlas,...g.sprite,g.x,y,g.w,height);
      return;
    }
    pen.save();
    pen.translate(g.x,y);
    pen.scale(g.w/g.width*g.ratio,height/100*g.ratio);
    pen.font='128px FlyerInk, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
    pen.lineJoin="round"; pen.lineWidth=1.7;
    pen.strokeStyle=pen.fillStyle="#fff";
    pen.strokeText(g.char,g.left,g.baseline); pen.fillText(g.char,g.left,g.baseline);
    pen.restore();
  }

  function inkRun(ctx,field,line,ink,opacity) {
    if (!line.glyphs.length) return;
    const [x,y,w,h]=field.box;
    pen.clearRect(x,y,w,h);
    pen.save(); pen.beginPath(); pen.rect(x,y,w,h); pen.clip();
    for (const g of line.glyphs) paintGlyph(g,line.y,line.h);
    pen.globalCompositeOperation="source-in";
    pen.fillStyle=inks[ink]; pen.fillRect(x,y,w,h);
    pen.restore();
    ctx.globalAlpha=opacity;
    ctx.drawImage(mask,x,y,w,h,x,y,w,h);
    ctx.globalAlpha=1;
  }

  function face(ctx,img,box,mirrored=false) {
    const iw=img.videoWidth || img.naturalWidth || img.width;
    const ih=img.videoHeight || img.naturalHeight || img.height;
    const scale=Math.max(box.w/iw,box.h/ih);
    const sw=box.w/scale, sh=box.h/scale;
    ctx.save(); ctx.translate(box.x+(mirrored?box.w:0),box.y);
    if (mirrored) ctx.scale(-1,1);
    ctx.drawImage(img,(iw-sw)/2,(ih-sh)/2,sw,sh,0,0,box.w,box.h);
    ctx.restore();
  }

  function printPhoto(image,mirrored=false) {
    const print=canvas(522,732), ctx=print.getContext("2d");
    face(ctx,image,{x:0,y:0,w:522,h:732},mirrored);
    const pixels=ctx.getImageData(0,0,522,732), p=pixels.data;
    let seed=584;
    for(let i=0;i<p.length;i+=4) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const noise=(seed/4294967296-.5)*23;
      const grey=.30*p[i]+.59*p[i+1]+.11*p[i+2];
      for(let k=0;k<3;k++) p[i+k]=5+.94*(.82*p[i+k]+.18*grey)+noise;
    }
    ctx.putImageData(pixels,0,0);
    return print;
  }

  function draw(target,values,photo,editor=false) {
    const ctx=target.getContext("2d"), positions={};
    ctx.clearRect(0,0,800,1040);
    if(photo) face(ctx,photo,portrait);
    else ctx.drawImage(plate,16,36,260,366,portrait.x,portrait.y,portrait.w,portrait.h);
    ctx.drawImage(plate,0,0,800,1040);
    for (const f of fields) {
      const raw=values[f.id] || "", blank=!raw.trim();
      const value=blank && editor ? f.hint : raw;
      const lines=layout(f,value);
      positions[f.id]=lines;
      const opacity=blank ? .44 : 1;
      for (const [i,l] of lines.entries()) {
        inkRun(ctx,f,l,f.rows && i%2 ? 0 : f.ink,opacity);
      }
    }
    return positions;
  }

  function caret(ctx,lines,start,end) {
    for (const [i,l] of lines.entries()) {
      if (end<l.start || start>l.end) continue;
      const idx=pos=>l.glyphs.filter(g=>g.end<=pos).length;
      const left=l.edges[idx(start)], right=l.edges[idx(end)];
      if(start!==end) {ctx.fillStyle="#4398ea55"; ctx.fillRect(left,l.y,right-left,l.h);}
      else if(start!==l.end || lines[i+1]?.start!==start) {
        ctx.fillStyle="#d31971"; ctx.fillRect(Math.min(left,792),l.y,3,l.h);
      }
    }
  }
  function indexAt(lines,x,y) {
    const distance=l=>Math.max(l.y-y,y-l.y-l.h,0);
    const line=lines.reduce((a,b)=>distance(b)<distance(a)?b:a);
    const n=line.edges.reduce((best,p,i)=>Math.abs(x-p)<Math.abs(x-line.edges[best])?i:best,0);
    return line.glyphs[n]?.start ?? line.end;
  }
  return {fields, ready, draw, caret, indexAt, printPhoto, load};
})();
