(() => {
  const get = (id) => document.getElementById(id);
  const trigger = get("prove");
  const panel = get("puzzle");
  const robots = Array.from(panel.querySelectorAll(".robot"));
  const directions = ["upright", "tilted right", "upside down", "tilted left"];
  const prompt = get("instructions").textContent;
  const title = get("puzzle-title").textContent;
  let current;

  async function request(path, data, signal) {
    const response = await fetch("/contact/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      cache: "no-store",
      signal,
    });
    if (!response.ok) throw new Error("Contact puzzle unavailable");
    return response.json();
  }

  function closePuzzle() {
    current?.abort();
    current = null;
    panel.hidden = true;
    panel.classList.remove("solved");
    trigger.setAttribute("aria-expanded", "false");
    get("robots").hidden = get("retry").hidden = get("unlocked").hidden = true;
    get("instructions").hidden = false;
    get("puzzle-title").textContent = title;
    get("progress").textContent = get("number").textContent = "";
    for (const id of ["call", "text"]) get(id).removeAttribute("href");
    for (const robot of robots) robot.onclick = null;
  }

  function showRetry(signal) {
    if (signal.aborted) return;
    get("robots").hidden = true;
    get("instructions").textContent = "Let’s try a fresh puzzle.";
    get("retry").hidden = false;
    get("retry").focus({ preventScroll: true });
  }

  function showContact(number) {
    const digits = number.slice(2);
    get("number").textContent =
      "+1 (" + digits.slice(0, 3) + ") " + digits.slice(3, 6) + "-" + digits.slice(6);
    get("call").href = "tel:" + number;
    get("text").href = "sms:" + number;
    panel.classList.add("solved");
    get("puzzle-title").textContent = "Perfect alignment.";
    get("instructions").hidden = true;
    get("unlocked").hidden = false;
    get("progress").textContent = "Solved. My cell phone number is now visible.";
    get("unlocked").focus({ preventScroll: true });
  }

  async function openPuzzle() {
    closePuzzle();
    current = new AbortController();
    const { signal } = current;
    trigger.setAttribute("aria-expanded", "true");
    panel.hidden = false;
    get("instructions").textContent = "Waking up the robots…";
    try {
      const { id, start } = await request("start", {}, signal);
      if (signal.aborted) return;
      const turns = [0, 0, 0];
      const angle = (i) => (start[i] + turns[i]) % 4;
      function draw(robot, i) {
        robot.querySelector("svg").style.transform =
          "rotate(" + 90 * (start[i] + turns[i]) + "deg)";
        robot.setAttribute(
          "aria-label",
          "Robot " + (i + 1) + ", " + directions[angle(i)] + ". Turn clockwise",
        );
      }
      robots.forEach((robot, i) => {
        robot.disabled = false;
        draw(robot, i);
        robot.onclick = async () => {
          turns[i]++;
          draw(robot, i);
          const aligned = robots.filter((_, j) => !angle(j)).length;
          get("progress").textContent = directions[angle(i)] + ". " + aligned + " of 3 upright.";
          if (aligned !== 3) return;
          for (const item of robots) item.disabled = true;
          try {
            const result = await request("solve", { id, turns: turns.map((n) => n % 4) }, signal);
            if (!signal.aborted) showContact(result.number);
          } catch {
            showRetry(signal);
          }
        };
      });
      get("instructions").textContent = prompt;
      get("robots").hidden = false;
      if (document.activeElement === trigger || document.activeElement === document.body) {
        robots[0].focus({ preventScroll: true });
      }
    } catch {
      showRetry(signal);
    }
  }

  trigger.onclick = () => (panel.hidden ? openPuzzle() : closePuzzle());
  get("retry").onclick = openPuzzle;
  panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closePuzzle();
      trigger.focus();
    }
  });
  window.addEventListener("pagehide", closePuzzle);
  if (location.protocol === "http:" || location.protocol === "https:") {
    get("invitation").hidden = false;
  }
})();
