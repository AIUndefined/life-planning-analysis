"use strict";

const LogHistory = (() => {
  let page = 1;
  let request;
  let timer;
  let selectedDate = "";
  let month = "";
  let calendar = {months: [], days: {}};
  function fullDate(iso) {
    const options = {year:"numeric", month:"long", day:"numeric"};
    if (language === "zh-TW") return `${dateLabel(iso, options)}（${dateLabel(iso, {weekday:"short"})}）`;
    return dateLabel(iso, {...options, weekday:"short"});
  }
  function entryCount(count) {
    return language === "zh-TW" ? `${count} 筆紀錄` : `${count} ${count === 1 ? "entry" : "entries"}`;
  }

  function renderCalendar(focusDate = document.activeElement?.dataset.historyDate) {
    const {months, days} = calendar;
    $("#history-calendar").hidden = !months.length;
    if (!months.includes(month)) return;
    const select = $("#history-month");
    select.replaceChildren(...months.map(value =>
      new Option(dateLabel(value + "-01", {month:"long", year:"numeric"}), value)));
    select.value = month;
    $("#history-prev-month").disabled = select.selectedIndex === months.length - 1;
    $("#history-next-month").disabled = select.selectedIndex === 0;
    $("#history-all-dates").setAttribute("aria-pressed", String(!selectedDate));
    $("#history-weekdays").replaceChildren(...["Sun","Mon","Tue","Wed","Thu","Fri","Sat"]
      .map(day => element("span", null, dayLabel(day).replace(/^週/, ""))));

    const first = date(month + "-01");
    const last = new Date(first);
    last.setMonth(last.getMonth() + 1, 0);
    const tabStop = [focusDate, selectedDate].find(iso => iso?.startsWith(month)) || month + "-01";
    const grid = $("#history-days");
    const buttons = [];
    for (let n = 1; n <= last.getDate(); n++) {
      const iso = month + "-" + String(n).padStart(2, "0");
      const count = days[iso] || 0;
      const button = element("button", count ? "has-entries" : "", String(n));
      button.type = "button";
      button.dataset.historyDate = iso;
      button.tabIndex = iso === tabStop ? 0 : -1;
      button.setAttribute("aria-pressed", String(iso === selectedDate));
      button.title = `${fullDate(iso)} · ${entryCount(count)}`;
      button.setAttribute("aria-label", button.title);
      if (n === 1) button.style.gridColumnStart = String(first.getDay() + 1);
      buttons.push(button);
    }
    grid.replaceChildren(...buttons);
    if (focusDate === tabStop) grid.querySelector('[tabindex="0"]').focus({preventScroll:true});
  }

  function moveDayFocus(event) {
    const iso = event.target.dataset.historyDate;
    if (!iso) return;
    const cursor = new Date(iso + "T12:00:00Z");
    const weekday = cursor.getUTCDay();
    const delta = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7, Home:-weekday, End:6-weekday}[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    cursor.setUTCDate(cursor.getUTCDate() + delta);
    const next = cursor.toISOString().slice(0, 10);
    if (calendar.months.includes(next.slice(0, 7))) {
      month = next.slice(0, 7);
      renderCalendar(next);
    }
  }

  function excerpt(sections, query) {
    const text = sections.map(note => note.text).join(" · ")
      .replace(/^[ \t]*(?:={4,}|-{4,}|_{4,})[ \t]*$/gm, "")
      .replace(/^[ \t]*#{1,6}[ \t]+/gm, "").replace(/\s+/g, " ").trim();
    const length = 140;
    if (text.length <= length) return text;
    const folded = text.toLowerCase();
    const positions = query.toLowerCase().split(/\s+/).filter(Boolean)
      .map(term => folded.indexOf(term)).filter(index => index >= 0);
    const firstMatch = positions.length ? Math.min(...positions) : 0;
    const start = Math.max(0, Math.min(firstMatch - 32, text.length - length));
    return (start ? "…" : "") + text.slice(start, start + length).trim() + (start + length < text.length ? "…" : "");
  }

  function renderEntries(entries, categories, query) {
    const fragment = document.createDocumentFragment();
    let previousDate, group;
    for (const entry of entries) {
      if (previousDate !== entry.date) {
        group = element("section", "history-day");
        if (!selectedDate) {
          const heading = element("h3");
          const day = element("time", null, fullDate(entry.date));
          day.dateTime = entry.date;
          heading.append(day);
          group.append(heading);
        }
        fragment.append(group);
        previousDate = entry.date;
      }
      const row = element("button", "history-entry");
      row.type = "button";
      row.setAttribute("aria-haspopup", "dialog");
      const time = element("span", "history-time", `${entry.start} – ${entry.end}`);
      if (entry.end_date !== entry.date) time.append(element("small", null, `Ends ${dateLabel(entry.end_date)}`));
      const body = element("span", "history-entry-body");
      const tags = element("span", "history-tags");
      tags.append(...entry.categories.map(name => categoryTag(name, categories)));
      const preview = element("span", "history-excerpt");
      preview.textContent = excerpt(entry.note_sections, query);
      const meta = element("span", "history-entry-meta");
      meta.append(time, tags);
      body.append(meta, preview);
      const arrow = element("span", "history-arrow", "›");
      arrow.setAttribute("aria-hidden", "true");
      row.append(body, arrow);
      row.addEventListener("click", () => openActivity(entry, entry.note_sections[0].text, categories));
      group.append(row);
    }
    $("#history-results").replaceChildren(fragment);
  }

  async function load(nextPage = 1, focusResults = false, reload = false) {
    clearTimeout(timer);
    request?.abort();
    const controller = new AbortController();
    request = controller;
    page = nextPage;
    const query = $("#history-query").value.trim();
    const select = $("#history-category");
    const category = select.value;
    const params = new URLSearchParams({q:query, category, page, date:selectedDate});
    if (reload) params.set("reload", "1");
    const status = $("#history-status");
    $("#history-scope").textContent = selectedDate ? fullDate(selectedDate) : tr(query || category ? "Search results" : "All entries");
    status.textContent = tr(reload ? "Reloading logs…" : "Loading log history…");
    $("#history-results").setAttribute("aria-busy", "true");
    $("#history-pagination").hidden = true;
    $("#history-retry").hidden = true;
    $("#history-export").hidden = true;
    $("#history-clear").disabled = !query && !category && !selectedDate;
    try {
      const response = await fetch(`/api/history?${params}`, {signal:controller.signal});
      if (!response.ok) throw new Error("History request failed");
      const data = await response.json();
      if (controller.signal.aborted) return;
      page = data.page;
      calendar = data.calendar;
      if (!calendar.months.includes(month)) {
        month = Object.keys(calendar.days).sort().at(-1)?.slice(0, 7) || calendar.months[0] || "";
      }
      $("#history-legend").textContent = tr(query || category ? "Matching days" : "Days with entries");
      renderCalendar();
      select.replaceChildren(new Option(tr("All categories"), ""));
      const names = data.categories.map(item => item.name);
      if (category && !names.includes(category)) names.push(category);
      for (const name of names) select.add(new Option(label(name), name));
      select.value = category;
      renderEntries(data.entries, data.categories, query);
      const skipped = $("#history-skipped");
      skipped.hidden = !data.skipped_files.length;
      skipped.textContent = tr("Could not read these CSV files") + " · " + data.skipped_files.join(", ");
      if (data.total) {
        $("#history-export").href = `/api/history/summary?${new URLSearchParams({q:query, category, date:selectedDate})}`;
        $("#history-export").hidden = false;
        const first = (page - 1) * data.page_size + 1;
        const last = first + data.entries.length - 1;
        let count = entryCount(data.total);
        if (data.total > data.page_size) {
          count = language === "zh-TW" ? `第 ${first}–${last} 筆，共 ${data.total} 筆` : `${first}–${last} of ${count}`;
        }
        status.textContent = count;
        $("#history-prev").disabled = page === 1;
        $("#history-next").disabled = last === data.total;
        $("#history-pagination").hidden = data.total <= data.page_size;
      } else {
        status.textContent = tr(query || category ? "No matching entries. Try another search or clear the filters."
          : selectedDate ? "No entries on this date." : "No archived entries yet.");
      }
      if (reload && state.view === "history" && !data.skipped_files.length) toast("Logs reloaded.");
      if (focusResults && state.view === "history") status.focus();
    } catch {
      if (controller.signal.aborted) return;
      status.textContent = tr("Could not load log history.");
      $("#history-results").replaceChildren();
      $("#history-skipped").hidden = true;
      $("#history-retry").hidden = false;
    } finally {
      if (!controller.signal.aborted) $("#history-results").setAttribute("aria-busy", "false");
    }
  }

  function init() {
    const search = $("#history-query");
    function applyFilters() {
      if (!selectedDate) month = "";
      load();
    }
    function scheduleSearch(event) {
      clearTimeout(timer);
      request?.abort();
      $("#history-export").hidden = true;
      if (!event.isComposing) timer = setTimeout(applyFilters, 180);
    }
    search.addEventListener("input", scheduleSearch);
    search.addEventListener("compositionend", scheduleSearch);
    $("#history-filters").addEventListener("submit", event => {event.preventDefault(); applyFilters();});
    $("#history-category").addEventListener("change", applyFilters);
    $("#history-clear").addEventListener("click", () => {
      search.value = "";
      $("#history-category").value = "";
      selectedDate = "";
      search.focus();
      applyFilters();
    });
    const selectMonth = $("#history-month");
    const showMonth = index => {
      month = calendar.months[index];
      renderCalendar();
    };
    selectMonth.addEventListener("change", () => showMonth(selectMonth.selectedIndex));
    $("#history-prev-month").addEventListener("click", () => showMonth(selectMonth.selectedIndex + 1));
    $("#history-next-month").addEventListener("click", () => showMonth(selectMonth.selectedIndex - 1));
    $("#history-days").addEventListener("keydown", moveDayFocus);
    $("#history-days").addEventListener("click", event => {
      if (!event.target.dataset.historyDate) return;
      selectedDate = event.target.dataset.historyDate;
      month = selectedDate.slice(0, 7);
      load();
    });
    $("#history-all-dates").addEventListener("click", () => {
      selectedDate = "";
      load();
    });
    $("#history-reload").addEventListener("click", async () => {
      await load(page, false, true);
      loadReviewWeeks();
    });
    $("#history-retry").addEventListener("click", () => load(page));
    $("#history-prev").addEventListener("click", () => load(page - 1, true));
    $("#history-next").addEventListener("click", () => load(page + 1, true));
  }

  return {init, open: () => load(page)};
})();
