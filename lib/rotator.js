function weightedPick(destinations, rng) {
  const total = destinations.reduce((sum, dest) => sum + Number(dest.weight || 1), 0);
  let roll = rng(total);
  for (const dest of destinations) {
    roll -= Number(dest.weight || 1);
    if (roll <= 0) return dest;
  }
  return destinations[destinations.length - 1];
}

function capAllows(dest, counts) {
  if (dest.click_cap == null) return true;
  const used = counts.get(String(dest.id)) || 0;
  return used < Number(dest.click_cap);
}

/**
 * Pick the next destination. Bots use the same eligible set as people
 * (no alternate page) but the caller does not advance the round-robin
 * cursor or consume a cap when the hit is a bot.
 */
export function chooseDestination({ link, destinations, counts, isBot, stickyId, rng }) {
  const ordered = [...destinations].sort((a, b) => a.sort_order - b.sort_order || String(a.id).localeCompare(String(b.id)));
  const eligible = ordered.filter((dest) => dest.is_active && capAllows(dest, counts));
  const random = rng || ((total) => 1 + Math.floor(Math.random() * total));

  if (link.type === "redirect") {
    if (eligible[0]) return { destination: eligible[0], usedFallback: false, advance: false, setSticky: false };
    if (link.fallback_url) return { destination: null, usedFallback: true, url: link.fallback_url, advance: false, setSticky: false };
    return null;
  }

  if (link.rotation_mode === "split_test" && stickyId) {
    const sticky = eligible.find((dest) => String(dest.id) === String(stickyId));
    if (sticky) return { destination: sticky, usedFallback: false, advance: false, setSticky: false };
  }

  if (eligible.length === 0) {
    if (link.fallback_url) return { destination: null, usedFallback: true, url: link.fallback_url, advance: false, setSticky: false };
    return null;
  }

  if (link.rotation_mode === "round_robin") {
    if (ordered.length === 0) {
      return link.fallback_url
        ? { destination: null, usedFallback: true, url: link.fallback_url, advance: false, setSticky: false }
        : null;
    }
    const start = ((Number(link.rr_cursor) % ordered.length) + ordered.length) % ordered.length;
    for (let step = 0; step < ordered.length; step += 1) {
      const index = (start + step) % ordered.length;
      const candidate = ordered[index];
      if (!eligible.includes(candidate)) continue;
      return {
        destination: candidate,
        usedFallback: false,
        advance: !isBot,
        nextCursor: (index + 1) % ordered.length,
        setSticky: false,
      };
    }
  }

  if (link.rotation_mode === "weighted" || link.rotation_mode === "split_test") {
    return {
      destination: weightedPick(eligible, random),
      usedFallback: false,
      advance: false,
      setSticky: link.rotation_mode === "split_test" && !isBot,
    };
  }

  return null;
}
