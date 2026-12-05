(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const editor=$("composer"), camera=$("camera"), paper=$("stock"), portraitButton=$("photo-slot");
  const board=$("artboard"), sheet=$("sheet-window"), publish=$("publish");
  const saveDraft=$("save-draft");
  const video=camera.querySelector("video"), shutter=$("shutter"), file=$("photo-file");
  const options=$("photo-options"), preview=camera.querySelector(".camera-preview"), captureFile=$("capture-file");
  let deviceCapture=false;
  const inputs=new Map();
  let faceImage=null, layouts={}, active=null, stream=null, cameraRequest=0, working=false, ready=false;
  let pendingFrame=0;

  function message(text="") {
    $("editor-message").textContent=text;
    $("editor-message").hidden=!text;
  }
  function values() { return Object.fromEntries([...inputs].map(([id,input])=>[id,input.value])); }
  function paint() {
    pendingFrame=0;
    if (!editor.open || !ready) return;
    layouts=flyerPrint.draw(paper,values(),faceImage,true);
    if (active && active===document.activeElement) {
      const id=active.dataset.field;
      flyerPrint.caret(paper.getContext("2d"),layouts[id],active.selectionStart,active.selectionEnd);
    }
  }
  function repaint() {
    if (editor.open && !pendingFrame) pendingFrame=requestAnimationFrame(paint);
  }

  for (const f of flyerPrint.fields) {
    const input=document.createElement("textarea");
    input.className="ink-slot"; input.dataset.field=f.id;
    input.setAttribute("aria-label",f.label); input.spellcheck=false; input.autocomplete="off";
    input.rows=f.rows || 1; input.maxLength=f.rows ? 360 : f.id==="name" ? 60 : 140;
    const [x,y,w,h]=f.box;
    Object.assign(input.style,{left:x+"px",top:y+"px",width:w+"px",height:h+"px",fontSize:(h/(f.rows || 1))+"px"});
    input.addEventListener("focus",()=>{ active=input; repaint(); });
    input.addEventListener("blur",()=>{ active=null; repaint(); });
    input.addEventListener("input",repaint);
    input.addEventListener("select",repaint);
    input.addEventListener("keyup",repaint);
    let down;
    input.addEventListener("pointerdown",e=>{ down=[e.clientX,e.clientY,performance.now()]; });
    input.addEventListener("click",e=>{
      if (!down || !input.value || e.detail>1 || !layouts[f.id] ||
          performance.now()-down[2]>450 || Math.hypot(e.clientX-down[0],e.clientY-down[1])>7) return;
      const rect=board.getBoundingClientRect(), scale=800/rect.width;
      const idx=flyerPrint.indexAt(layouts[f.id],(e.clientX-rect.left)*scale,(e.clientY-rect.top)*scale);
      input.setSelectionRange(idx,idx); repaint();
    });
    board.append(input); inputs.set(f.id,input);
  }
  document.addEventListener("selectionchange",()=>{ if (active && editor.open) repaint(); });
  function fitBoard() {
    if (editor.open) board.style.transform="scale("+sheet.getBoundingClientRect().width/800+")";
  }
  new ResizeObserver(fitBoard).observe(sheet);
  function fitViewport() {
    const view=window.visualViewport;
    if (!view || !editor.open) return;
    editor.style.setProperty("--editor-height",view.height+"px");
    editor.style.setProperty("--editor-center",(view.offsetTop+view.height/2)+"px");
    fitBoard();
  }
  window.visualViewport?.addEventListener("resize",fitViewport);
  window.visualViewport?.addEventListener("scroll",fitViewport);
  $("new-flyer").addEventListener("click",async()=>{
    if (editor.open) return;
    document.dispatchEvent(new Event("flyer-editor-open"));
    editor.showModal(); fitViewport(); fitBoard();
    window.trackFlyer?.("flyer_create_start", "editor");
    try { await flyerPrint.ready; ready=true; saveDraft.disabled=false; repaint(); }
    catch { message("전단지 양식을 불러오지 못했습니다. 페이지를 다시 열어 주세요."); }
  });
  editor.addEventListener("cancel",e=>{ if (working) e.preventDefault(); });
  editor.addEventListener("close",()=>{
    if (camera.open) camera.close();
    $("new-flyer").focus({preventScroll:true});
  });

  function stopCamera() {
    cameraRequest++;
    if (stream) stream.getTracks().forEach(track=>track.stop());
    stream=null; video.pause(); video.srcObject=null; shutter.disabled=true;
  }
  function usePhoto(img) {
    faceImage=img;
    window.trackFlyer?.("flyer_photo_add", "editor");
    portraitButton.classList.add("has-photo");
    portraitButton.setAttribute("aria-label","전단지 사진 변경");
    message(); repaint();
  }
  function showOptions(text="") {
    preview.hidden=true; options.hidden=false; options.inert=false;
    $("camera-message").textContent=text;
  }
  function cameraFallback(text) {
    stopCamera(); deviceCapture=true; showOptions(text);
    $("take-photo").focus({preventScroll:true});
  }
  portraitButton.addEventListener("click",()=>{
    if (working || camera.open) return;
    deviceCapture=false; showOptions(); camera.showModal();
  });
  $("choose-photo").addEventListener("click",()=>file.click());
  $("take-photo").addEventListener("click",async()=>{
    if (deviceCapture || !navigator.mediaDevices?.getUserMedia) {
      captureFile.click(); return;
    }
    options.hidden=true; preview.hidden=false;
    $("camera-message").textContent="카메라를 여는 중…";
    shutter.disabled=true;
    const token=++cameraRequest;
    try {
      const media=await navigator.mediaDevices.getUserMedia({
        video:{facingMode:{ideal:"user"},width:{ideal:720},height:{ideal:960}}, audio:false
      });
      if (!camera.open || token!==cameraRequest || document.hidden) {
        media.getTracks().forEach(track=>track.stop());
        if (document.hidden && camera.open && token===cameraRequest) camera.close();
        return;
      }
      stream=media; video.srcObject=media; await video.play();
      if (token!==cameraRequest) return;
      $("camera-message").textContent=""; shutter.disabled=false; shutter.focus({preventScroll:true});
      const [track]=media.getVideoTracks();
      track?.addEventListener("ended",()=>{
        if (camera.open && token===cameraRequest) cameraFallback("카메라 연결이 끊겼어요.");
      },{once:true});
    } catch(error) {
      if (token===cameraRequest && camera.open) {
        cameraFallback(error.name==="NotAllowedError" ? "카메라 권한이 꺼져 있어요. 촬영을 다시 누르면 기기 카메라를 요청합니다." : "카메라 미리보기를 열 수 없어요. 기기로 촬영하거나 사진을 선택해 주세요.");
      }
    }
  });
  shutter.addEventListener("click",()=>{
    if (!video.videoWidth || !video.videoHeight || !stream) return;
    usePhoto(flyerPrint.printPhoto(video,true)); stopCamera(); camera.close();
  });
  camera.querySelector(".close-editor").addEventListener("click",()=>camera.close());
  camera.addEventListener("close",()=>{ stopCamera(); if (editor.open) portraitButton.focus({preventScroll:true}); });
  async function readPhoto(event) {
    const input=event.currentTarget, selected=input.files[0];
    input.value="";
    if (!selected || !camera.open) return;
    const token=++cameraRequest, url=URL.createObjectURL(selected);
    options.inert=true;
    $("camera-message").textContent="사진을 불러오는 중…";
    try {
      const img=await flyerPrint.load(url);
      if (token!==cameraRequest || !camera.open) return;
      usePhoto(flyerPrint.printPhoto(img)); camera.close();
    } catch {
      if (token===cameraRequest && camera.open) {
        $("camera-message").textContent="사진을 읽지 못했어요. JPEG 또는 PNG 사진을 선택해 주세요.";
      }
    } finally {
      URL.revokeObjectURL(url);
      if (token===cameraRequest) options.inert=false;
    }
  }
  file.addEventListener("change",readPhoto);
  captureFile.addEventListener("change",readPhoto);
  document.addEventListener("visibilitychange",()=>{
    if (document.hidden && stream && camera.open) camera.close();
  });
  window.addEventListener("pagehide",stopCamera);

  // Remove prints saved by older versions. The current pile lives only in this document.
  try { window.indexedDB?.deleteDatabase("street-personal-flyers"); }
  catch { /* Some file and private contexts disable IndexedDB. */ }
  function printCanvas(data) {
    const canvas=Object.assign(document.createElement("canvas"),{width:800,height:1040});
    flyerPrint.draw(canvas,data,faceImage,false);
    return canvas;
  }
  saveDraft.addEventListener("click",async()=>{
    if (!ready || working) return;
    const data=values();
    saveDraft.disabled=true;
    window.trackFlyer?.("flyer_save_click", "editor");
    try {
      const outcome=await saveFlyer(printCanvas(data),data.name);
      window.trackFlyer?.(outcome, "editor");
    } catch {
      window.trackFlyer?.("flyer_save_error", "editor");
      message("사진을 저장하지 못했어요. 다시 시도해 주세요.");
    }
    finally { saveDraft.disabled=working; }
  });
  publish.addEventListener("click",async()=>{
    if (working) return;
    const data=values();
    if (!faceImage && !Object.values(data).some(text=>text.trim())) { editor.close(); return; }
    if (!ready) return;
    working=true; saveDraft.disabled=true; publish.disabled=true; editor.setAttribute("aria-busy","true");
    try {
      const shot=printCanvas(data);
      const blob=await new Promise((resolve,reject)=>shot.toBlob(b=>b ? resolve(b) : reject(Error("encoding failed")),"image/webp",.95));
      const person={image:URL.createObjectURL(blob), name:data.name.trim() || "내 전단지",
        role:data.role.trim(), pitch:[data.lead,data.emphasis,data.hook,data.pitch].filter(Boolean).join(" "),
        career:data.career.split("\n").filter(Boolean)};
      document.dispatchEvent(new CustomEvent("personal-flyer",{detail:person}));
      for(const el of inputs.values()) el.value="";
      faceImage=null; portraitButton.classList.remove("has-photo");
      portraitButton.setAttribute("aria-label","전단지 사진 추가");
      editor.close();
    } catch { message("전단지를 만들지 못했어요. 입력 내용은 그대로 있으니 다시 시도해 주세요."); }
    finally { working=false; saveDraft.disabled=false; publish.disabled=false; editor.removeAttribute("aria-busy"); }
  });
})();
