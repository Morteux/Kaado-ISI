// Simple self-graded flashcards (business vocabulary, keigo verbs, できる日本語 初中級 and 中級).
// Reuses the KaadoSRS engine (srs.js); progress is stored separately from the main campaign.
(function () {
  "use strict";
  const STORAGE_KEY = "kaado-isi-business-flashcards-v1";
  const FURIGANA_KEY = "kaado-isi-business-flashcards-furigana";
  // Each deck keeps its own card keys, so progress never mixes between decks.
  const DECKS = {
    business: { title: "Business vocabulary", words: (window.BUSINESS_JAPANESE_WORDS || []).map(w => ({ ...w, key: "business:" + w.jp })) },
    // Keigo cards are shown in ます form (KEIGO_VERBS_MASU); the key keeps the dictionary form so progress is preserved.
    keigo: { title: "Keigo verbs (尊敬語 · 謙譲語)", words: (window.KEIGO_VERBS || []).map(w => {
      const masu = (window.KEIGO_VERBS_MASU || {})[w.jp];
      const display = masu ? { furi: masu[0], sonkei: masu[1], kenjou: masu[2] } : {};
      return { ...w, ...display, key: "keigo:" + w.jp };
    }) },
    // できる日本語 初中級: one lesson per textbook topic, labelled with its section titles.
    shochukyu: { title: "できる日本語 初中級", words: (window.DEKIRU_SHOCHUKYU_WORDS || []).map(w => ({ ...w, key: "shochukyu:" + w.topic + ":" + w.jp })),
      lessonName: n => {
        const titles = window.DEKIRU_SHOCHUKYU_TOPIC_TITLES || {}, parts = [titles[n + "-1"], titles[n + "-2"]].filter(Boolean);
        return "Topic " + n + (parts.length ? " · " + parts.join(" / ") : "");
      } },
    // できる日本語 中級: one lesson per textbook topic.
    chukyu: { title: "できる日本語 中級", words: (window.DEKIRU_CHUKYU_WORDS || []).map(w => ({ ...w, key: "chukyu:" + w.lesson + ":" + w.jp })),
      lessonName: n => "Topic " + n }
  };
  const DECK_KEY = "kaado-isi-flashcards-deck";
  let deckId = DECKS[localStorage.getItem(DECK_KEY)] ? localStorage.getItem(DECK_KEY) : "business";
  const deckWords = () => DECKS[deckId].words;
  const $ = id => document.getElementById(id);

  let store = {};
  try { store = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") || {}; } catch { store = {}; }
  let queue = [], current = null, flipped = false, reversed = false, done = 0;
  let showFurigana = localStorage.getItem(FURIGANA_KEY) !== "off";
  const KANJI_RE = /[\u3400-\u9fff々]/;

  // Parse "{漢字|かんじ}" groups into [text, ruby] pairs; plain text gets an empty ruby.
  function furiganaParts(w) {
    const source = w.furi || (KANJI_RE.test(w.jp) && ![...w.jp].some(ch => /[\u3040-\u30ff]/.test(ch)) ? "{" + w.jp + "|" + w.reading + "}" : w.jp);
    const parts = [], re = /\{([^|}]+)\|([^}]+)\}/g;
    let last = 0, m;
    while ((m = re.exec(source))) {
      if (m.index > last) parts.push([source.slice(last, m.index), ""]);
      parts.push([m[1], m[2]]);
      last = re.lastIndex;
    }
    if (last < source.length) parts.push([source.slice(last), ""]);
    return parts;
  }

  function renderJapanese(el, w, withFurigana) {
    el.replaceChildren();
    for (const [text, ruby] of furiganaParts(w)) {
      if (!ruby || !withFurigana) { el.append(text); continue; }
      const r = document.createElement("ruby"), rt = document.createElement("rt");
      rt.textContent = ruby;
      r.append(text, rt);
      el.append(r);
    }
  }

  // Each alternative form ("A／B") goes on its own line, always with furigana.
  function renderKeigoForms(el, forms) {
    el.replaceChildren();
    for (const form of String(forms || "—").split("／")) {
      const line = document.createElement("div");
      renderJapanese(line, { jp: form, furi: form }, true);
      el.append(line);
    }
  }

  // Quick-reference table for decks with keigo forms.
  function renderTable() {
    const words = deckWords(), hasKeigo = words.some(w => w.sonkei || w.kenjou);
    // The button is always visible (also on mobile) and switches to the keigo deck when needed.
    if (!hasKeigo) { $("tableView").hidden = true; }
    $("tableBtn").textContent = $("tableView").hidden ? "Keigo table" : "Hide table";
    const body = $("keigoTableBody");
    body.replaceChildren();
    if (!hasKeigo || $("tableView").hidden) return;
    for (const w of words) {
      const tr = document.createElement("tr");
      const left = document.createElement("td"), mid = document.createElement("td"), right = document.createElement("td");
      // The table shows ます forms and no translations; falls back to the dictionary forms.
      renderKeigoForms(left, w.sonkei);
      renderKeigoForms(right, w.kenjou);
      mid.className = "verb";
      mid.lang = "ja";
      renderJapanese(mid, w, true);
      tr.append(left, mid, right);
      body.append(tr);
    }
  }

  function selectedWords() {
    const lesson = $("lessonSelect").value, words = deckWords();
    return lesson === "all" ? words : words.filter(w => String(w.lesson) === lesson);
  }

  function renderLessons() {
    const select = $("lessonSelect");
    const lessons = [...new Set(deckWords().map(w => w.lesson).filter(Boolean))].sort((a, b) => a - b);
    select.replaceChildren(new Option("All lessons", "all"));
    const name = DECKS[deckId].lessonName || (n => "Lesson " + n);
    for (const lesson of lessons) select.add(new Option(name(lesson), String(lesson)));
    $("lessonLabel").hidden = !lessons.length;
  }

  function setFurigana(on) {
    showFurigana = on;
    try { localStorage.setItem(FURIGANA_KEY, on ? "on" : "off"); } catch {}
    document.querySelectorAll(".furigana-toggle").forEach(b => { b.textContent = "Furigana: " + (on ? "on" : "off"); b.setAttribute("aria-pressed", String(on)); });
    if (current && !reversed) renderJapanese($("front"), current, showFurigana);
  }

  const state = w => KaadoSRS.normalizeState(store[w.key], w.key);
  const save = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch {} };
  const list = v => (Array.isArray(v) ? v : v ? [v] : []).filter(Boolean);
  const meaning = w => list(w.es).join(", ") || list(w.en).join(", ");

  function shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; }
    return items;
  }

  function dueCount(now = Date.now()) { return selectedWords().filter(w => KaadoSRS.isDue(state(w), now, w.key)).length; }

  function renderSummary() {
    const words = selectedWords();
    const learned = words.filter(w => state(w).stage >= 3).length;
    $("summary").textContent = words.length
      ? `${words.length} cards · ${dueCount()} due · ${learned} learned (stage ≥ 3)`
      : "This deck has no cards yet.";
    $("startBtn").disabled = !dueCount();
    $("practiceBtn").disabled = !words.length;
  }

  function start(all) {
    const now = Date.now();
    const words = selectedWords();
    queue = shuffle(all ? [...words] : words.filter(w => KaadoSRS.isDue(state(w), now, w.key)));
    done = 0;
    $("menu").hidden = true;
    $("study").hidden = false;
    next();
  }

  function next() {
    current = queue.shift() || null;
    flipped = false;
    if (!current) { finish(); return; }
    if (reversed) $("front").textContent = meaning(current);
    else renderJapanese($("front"), current, showFurigana);
    $("front").lang = reversed ? "es" : "ja";
    $("back").hidden = true;
    $("grade").hidden = true;
    $("flipBtn").hidden = false;
    $("progress").textContent = `${done} done · ${queue.length + 1} left`;
  }

  function flip() {
    if (!current || flipped) return;
    flipped = true;
    // The answer side always shows furigana so the reading can be checked.
    renderJapanese($("backJp"), current, true);
    // Keigo cards: 尊敬語 on the left, verb + translation in the centre, 謙譲語 on the right.
    const keigo = !!(current.sonkei || current.kenjou);
    document.querySelector(".back-grid").classList.toggle("keigo", keigo);
    $("colSonkei").hidden = $("colKenjou").hidden = !keigo;
    if (keigo) {
      renderKeigoForms($("backSonkei"), current.sonkei);
      renderKeigoForms($("backKenjou"), current.kenjou);
    }
    $("backMeaning").textContent = meaning(current);
    $("backNote").textContent = current.note || "";
    $("back").hidden = false;
    $("flipBtn").hidden = true;
    $("grade").hidden = false;
  }

  function grade(correct) {
    if (!current || !flipped) return;
    store[current.key] = KaadoSRS.reviewTransition({ previousState: state(current), key: current.key, correct, penalty: correct ? 0 : 1 });
    save();
    // Failed cards come back at the end of this session until answered correctly.
    if (!correct) queue.push(current); else done++;
    next();
  }

  function finish() {
    $("study").hidden = true;
    $("menu").hidden = false;
    $("progressMessage").textContent = done ? `Session complete: ${done} cards reviewed.` : "";
    renderSummary();
  }

  function resetProgress() {
    if (!confirm("Reset all Business Japanese flashcard progress in this browser?")) return;
    store = {}; save(); renderSummary();
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("startBtn").onclick = () => start(false);
    $("practiceBtn").onclick = () => start(true);
    $("flipBtn").onclick = flip;
    $("card").onclick = flip;
    $("againBtn").onclick = () => grade(false);
    $("goodBtn").onclick = () => grade(true);
    $("quitBtn").onclick = finish;
    $("resetBtn").onclick = resetProgress;
    for (const [id, deck] of Object.entries(DECKS)) $("deckSelect").add(new Option(deck.title, id));
    $("deckSelect").value = deckId;
    $("deckSelect").onchange = e => { deckId = e.target.value; try { localStorage.setItem(DECK_KEY, deckId); } catch {} renderLessons(); renderSummary(); renderTable(); };
    $("tableBtn").onclick = () => {
      if (deckId !== "keigo") { $("deckSelect").value = "keigo"; $("deckSelect").onchange({ target: $("deckSelect") }); $("tableView").hidden = false; }
      else $("tableView").hidden = !$("tableView").hidden;
      renderTable();
      if (!$("tableView").hidden) $("tableView").scrollIntoView({ behavior: "smooth", block: "start" });
    };
    $("lessonSelect").onchange = renderSummary;
    renderLessons();
    renderTable();
    document.querySelectorAll(".furigana-toggle").forEach(b => { b.onclick = e => { e.stopPropagation(); setFurigana(!showFurigana); }; });
    setFurigana(showFurigana);
    $("directionToggle").onchange = e => { reversed = e.target.checked; };
    document.addEventListener("keydown", e => {
      if ($("study").hidden) return;
      if (e.code === "Space" || e.key === "Enter") { e.preventDefault(); flip(); }
      else if (flipped && (e.key === "1" || e.key === "ArrowLeft")) grade(false);
      else if (flipped && (e.key === "2" || e.key === "ArrowRight")) grade(true);
    });
    renderSummary();
  });
})();
