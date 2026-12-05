const deck = document.querySelector(".deck");
const buttons = [...document.querySelectorAll(".choice")];
const hint = document.querySelector(".hint");
const result = document.querySelector("#result");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let gesture = null;
let moving = false;
let currentIndex = 0;

function showApplicant(card, index) {
  const applicant = applicants[index % applicants.length];
  const portrait = new Image();
  portrait.draggable = false;
  portrait.alt = [applicant.name, applicant.role, applicant.pitch, ...applicant.career].filter(Boolean).join(". ");
  portrait.fetchPriority = index === 0 ? "high" : "auto";
  portrait.src = `assets/ceos/${applicant.id}.webp`;
  card.replaceChildren(portrait);
}

// The two cards below the active one load ahead of the next swipe.
Array.from(deck.children).reverse().forEach((card, index) => {
  showApplicant(card, index);
  card.setAttribute("aria-hidden", String(index !== 0));
});

function dragTransform(x, y) {
  const angle = Math.max(-16, Math.min(16, (x / deck.offsetWidth) * 17));
  return `translate(${x}px, ${y * .22}px) rotate(${angle}deg)`;
}

function highlight(direction) {
  for (const button of buttons) {
    button.classList.toggle("engaged", Number(button.dataset.direction) === direction);
  }
}

async function finishMove(direction, dragDistance = 0) {
  if (moving || gesture) return;
  moving = true;
  const card = deck.lastElementChild;
  const start = card.style.transform || "none";
  const dismiss = direction !== 0;
  const exitDistance = Math.max(deck.offsetWidth * 1.35, Math.abs(dragDistance) + 64);
  const end = dismiss
    ? `translate(${direction * exitDistance}px, 20px) rotate(${direction * 16}deg)`
    : "none";

  if (dismiss) {
    hint.hidden = true;
    const nextImage = card.previousElementSibling.firstElementChild;
    if (!nextImage.complete) {
      // The browser can still display the résumé's alternative text if the request fails.
      await nextImage.decode().catch(() => {});
    }
  }
  highlight(direction);
  deck.classList.add("moving");
  deck.style.setProperty("--progress", dismiss ? 1 : 0);
  const frames = reducedMotion.matches
    ? [{ opacity: 1 }, { opacity: dismiss ? 0 : 1 }]
    : [{ transform: start, opacity: 1 }, { transform: end, opacity: dismiss ? 0 : 1 }];
  const animation = card.animate(frames, {
    duration: reducedMotion.matches ? 80 : dismiss ? 290 : 190,
    easing: "cubic-bezier(.22,.7,.25,1)",
    fill: "forwards",
  });
  await animation.finished;

  if (dismiss) {
    const applicant = applicants[currentIndex];
    window.trackFlyer?.(direction < 0 ? "flyer_skip" : "flyer_pick", "swipe", applicant);
    currentIndex = (currentIndex + 1) % applicants.length;
    card.setAttribute("aria-hidden", "true");
    deck.prepend(card);
    showApplicant(card, currentIndex + deck.children.length - 1);
    deck.lastElementChild.setAttribute("aria-hidden", "false");
    const action = direction < 0 ? "건너뛰었습니다" : "선택했습니다";
    result.textContent = `${applicant.name} 카드를 ${action}. 다음 카드는 ${applicants[currentIndex].name}입니다.`;
  }
  card.style.transform = "";
  animation.cancel();
  deck.classList.remove("moving");
  deck.style.removeProperty("--progress");
  highlight(0);
  moving = false;
}

deck.addEventListener("pointerdown", (event) => {
  if (moving || gesture || !event.isPrimary || event.button !== 0) return;
  gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, horizontal: false };
  deck.setPointerCapture(event.pointerId);
});

deck.addEventListener("pointermove", (event) => {
  if (gesture?.id !== event.pointerId) return;
  const x = event.clientX - gesture.x;
  const y = event.clientY - gesture.y;
  if (!gesture.horizontal) {
    if (Math.max(Math.abs(x), Math.abs(y)) < 7) return;
    if (Math.abs(y) > Math.abs(x)) {
      endGesture(event, true);
      return;
    }
    gesture.horizontal = true;
    deck.classList.add("dragging");
    hint.hidden = true;
  }
  const progress = Math.min(1, Math.abs(x) / (deck.offsetWidth * .6));
  deck.lastElementChild.style.transform = dragTransform(x, y);
  deck.style.setProperty("--progress", progress);
  highlight(Math.abs(x) >= deck.offsetWidth * .25 ? Math.sign(x) : 0);
});

function endGesture(event, cancelled) {
  if (gesture?.id !== event.pointerId) return;
  const { x, y, time, horizontal } = gesture;
  gesture = null;
  if (deck.hasPointerCapture(event.pointerId)) deck.releasePointerCapture(event.pointerId);
  deck.classList.remove("dragging");
  if (!horizontal) return;

  const distance = event.clientX - x;
  const fastFlick = Math.abs(distance) >= 30 && Math.abs(distance) / Math.max(1, event.timeStamp - time) > .5;
  const sideways = Math.abs(distance) >= Math.abs(event.clientY - y) * .75;
  const farEnough = Math.abs(distance) >= deck.offsetWidth * .25 || fastFlick;
  const direction = !cancelled && sideways && farEnough ? Math.sign(distance) : 0;
  finishMove(direction, distance);
}

deck.addEventListener("pointerup", (event) => endGesture(event, false));
deck.addEventListener("pointercancel", (event) => endGesture(event, true));
deck.addEventListener("lostpointercapture", (event) => endGesture(event, true));
for (const button of buttons) {
  button.addEventListener("click", () => finishMove(Number(button.dataset.direction)));
}

document.addEventListener("keydown", (event) => {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    finishMove(event.key === "ArrowLeft" ? -1 : 1);
  }
});
