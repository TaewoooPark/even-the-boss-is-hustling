/* Keep the native share call inside the tap, including on mobile Safari. */
async function saveFlyer(canvas, name) {
  const filename = (name.trim().replace(/[\\/:*?"<>|]/g, "-") || "내 전단지") + ".png";
  const url = canvas.toDataURL("image/png");
  if (navigator.canShare && navigator.share) {
    const binary = atob(url.slice(url.indexOf(",") + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const file = new File([bytes], filename, {type: "image/png"});
    if (navigator.canShare({files: [file]})) {
      try {
        await navigator.share({files: [file]});
        return "flyer_shared";
      } catch (error) {
        if (error.name === "AbortError") return "flyer_share_cancel";
      }
    }
  }
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  const parent = document.querySelector("dialog[open]") || document.body;
  parent.append(link);
  link.click();
  link.remove();
  return "flyer_download_start";
}
