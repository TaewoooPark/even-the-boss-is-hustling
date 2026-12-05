// Only names in the built-in catalog may be sent to Analytics.
function trackFlyer(eventName, surface, person) {
  const flyerName = applicants.includes(person) ? person.name : "개인 전단지";
  try {
    window.gtag?.("event", eventName, { content_group: flyerName, flyer_surface: surface });
  } catch {
    // A blocked analytics tag must not interrupt the interaction.
  }
}
