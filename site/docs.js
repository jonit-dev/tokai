// The guide: copy buttons on code blocks and the contents column following the
// section being read. The page reads fine without it.

const status = document.getElementById("copy-status");

for (const button of document.querySelectorAll("[data-copy-block]")) {
  button.addEventListener("click", async () => {
    const pre = button.parentElement?.querySelector("pre");
    if (!pre) return;
    try {
      await navigator.clipboard.writeText(pre.textContent.trim());
      button.textContent = "Copied";
      button.classList.add("is-done");
      if (status) status.textContent = "Copied to the clipboard.";
      setTimeout(() => {
        button.textContent = "Copy";
        button.classList.remove("is-done");
      }, 2000);
    } catch {
      // Clipboard blocked: select the text instead.
      window.getSelection()?.selectAllChildren(pre);
      if (status) status.textContent = "Press Ctrl+C or Cmd+C to copy the selected text.";
    }
  });
}

// ---- Contents: mark the last section whose heading has scrolled past the nav ----

const links = [...document.querySelectorAll('.toc a[href^="#"]')]
  .map((a) => ({ a, target: document.getElementById(a.getAttribute("href").slice(1)) }))
  .filter((l) => l.target);

let queued = false;
function mark() {
  queued = false;
  const line = 120;
  let current = links[0];
  for (const l of links) if (l.target.getBoundingClientRect().top <= line) current = l;
  for (const l of links) {
    if (l === current) l.a.setAttribute("aria-current", "true");
    else l.a.removeAttribute("aria-current");
  }
}

if (links.length) {
  addEventListener(
    "scroll",
    () => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(mark);
      }
    },
    { passive: true },
  );
  mark();
}

// ---- Find in the guide: every heading and the text under it, matched word by word ----

const search = document.querySelector(".toc__search");
const field = document.getElementById("guide-search");
const results = document.getElementById("guide-results");

/** Each heading with its anchor, where it sits, and the text up to the next heading. */
function indexGuide() {
  const entries = [];
  for (const heading of document.querySelectorAll(".doc h2, .doc h3, .doc h4")) {
    if (heading.closest(".faq")) continue;
    // A section's own heading links to the section (#live), any other heading to itself (#quota).
    const own = heading.parentElement?.matches("section[id]") && heading.parentElement.firstElementChild === heading;
    const anchor = own ? heading.parentElement.id : heading.id || heading.closest("section[id]")?.id;
    if (!anchor) continue;
    const title = heading.textContent.replace(/#$/, "").trim();
    // Where it sits: the nearest enclosing section with a heading other than this one.
    let around = heading.closest("section[id]");
    if (own) around = around?.parentElement?.closest("section[id]");
    const aroundHeading = around?.querySelector("h2, h3");
    const part = aroundHeading && aroundHeading !== heading ? aroundHeading.textContent.replace(/#$/, "").trim() : "";
    let text = "";
    for (let el = heading.nextElementSibling; el && !/^H[234]$/.test(el.tagName) && !el.matches("section[id]"); el = el.nextElementSibling) {
      text += ` ${el.textContent}`;
    }
    entries.push({ anchor, title, part: part === title ? "" : part, text: text.replace(/\s+/g, " ").trim(), lower: `${title} ${text}`.toLowerCase() });
  }
  return entries;
}

/** A short piece of `text` around the first word found, that word marked. */
function snippet(text, word) {
  const at = text.toLowerCase().indexOf(word);
  const small = document.createElement("small");
  if (at < 0) {
    small.textContent = text.slice(0, 90) + (text.length > 90 ? "…" : "");
    return small;
  }
  const from = Math.max(0, at - 40);
  const to = Math.min(text.length, at + word.length + 60);
  const mark = document.createElement("mark");
  mark.textContent = text.slice(at, at + word.length);
  small.append(from > 0 ? "…" : "", text.slice(from, at), mark, text.slice(at + word.length, to), to < text.length ? "…" : "");
  return small;
}

if (search && field && results) {
  search.hidden = false;
  let index = null;
  const show = () => {
    index ??= indexGuide();
    const phrase = field.value.toLowerCase().replace(/\s+/g, " ").trim();
    const words = phrase.split(" ").filter((w) => w.length > 1);
    results.replaceChildren();
    if (!words.length) return;
    // The exact phrase first (in a title, then in the text), then sections holding every word.
    const rank = (e) =>
      (e.title.toLowerCase().includes(phrase) ? 8 : 0) +
      (e.lower.includes(phrase) ? 4 : 0) +
      words.filter((w) => e.title.toLowerCase().includes(w)).length;
    const found = index
      .filter((e) => words.every((w) => e.lower.includes(w)))
      .map((e) => ({ e, score: rank(e) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
    if (!found.length) {
      const none = document.createElement("li");
      none.className = "is-none";
      none.textContent = "Nothing found. Try another word.";
      results.append(none);
      return;
    }
    for (const { e } of found) {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = `#${e.anchor}`;
      const title = document.createElement("span");
      title.textContent = e.part ? `${e.title} · ${e.part}` : e.title;
      a.append(title, snippet(e.text, e.lower.includes(phrase) ? phrase : words[0]));
      li.append(a);
      results.append(li);
    }
  };
  field.addEventListener("input", show);
  field.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      const first = results.querySelector("a");
      if (first) {
        event.preventDefault();
        location.hash = first.getAttribute("href");
      }
    } else if (event.key === "Escape") {
      field.value = "";
      results.replaceChildren();
    }
  });
}
