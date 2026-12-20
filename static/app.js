"use strict";
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const names = {HOUSE:"House",PRIORITIZATION:"Prioritization",INTERVIEW:"Interview","TOEIC/TOEFL":"TOEIC / TOEFL","TRAINING/CODING":"Training / Coding",LAW:"Law",FAMILY:"Family",FINANCE:"Finance",RELAXTION:"Relaxation","INDIVIDUAL-LEARNING":"Individual learning","INDIVIDUAL-LIFE":"Individual life"};
const state = {period:"week",view:"overview",data:null,cache:{},files:{},file:null,request:0,weeks:[],currentWeek:null};

const label = (name) => language === "zh-TW" && Object.hasOwn(categoryChinese,name) ? categoryChinese[name] : Object.hasOwn(names,name) ? names[name] : name;
const hours = (minutes) => (minutes / 60).toLocaleString(language === "zh-TW" ? "zh-TW" : "en-US",{maximumFractionDigits:2});
const color = (category) => category.color;
const date = (value) => new Date(`${value}T12:00:00`);
const dateLabel = (value,options={month:"short",day:"numeric"}) => date(value).toLocaleDateString(language === "zh-TW" ? "zh-TW" : "en-US",options);
function weekRangeLabel(start, end) {
  const first = date(start);
  const last = date(end);
  if (language === "zh-TW") {
    const monthDay = day => `${day.getMonth() + 1}/${day.getDate()}`;
    const lastYear = first.getFullYear() === last.getFullYear() ? "" : `${last.getFullYear()}/`;
    return `${first.getFullYear()}/${monthDay(first)}–${lastYear}${monthDay(last)}`;
  }
  return new Intl.DateTimeFormat("en-US", {year:"numeric", month:"short", day:"numeric"}).formatRange(first, last);
}
function element(tag,className,text) {const node = document.createElement(tag); if(className) node.className = className; if(text !== undefined) node.textContent = className === "activity-note" && state.data && !state.data.is_demo ? text : tr(text); return node;}
function swatch(value) {const dot = element("span","dot"); dot.style.backgroundColor = value; return dot;}
function toast(message) {$("#toast").textContent = tr(message); $("#toast").hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(() => {$("#toast").hidden = true;},3000);}
function setBusy(value) {
  $("#dashboard").setAttribute("aria-busy",String(value));
  $("#export").disabled = value || !state.data;
  updateWeekNavigation(value);
  const week = state.weeks.find(item => item.start === state.data?.archive_week);
  $$("[data-period]").forEach(button => {
    button.disabled = value || (button.dataset.period === "midweek" && week?.midweek === false);
    button.title = !value && button.disabled ? tr("No Sunday–Wednesday entries for this week.") : "";
  });
}

function reviewWeeks() {
  if (!state.currentWeek) return state.weeks;
  const weeks = state.weeks.filter(week => week.start !== state.currentWeek.start);
  return [...weeks, state.currentWeek].sort((a,b) => b.start.localeCompare(a.start));
}
function weekIndex(weeks) {
  return weeks.findIndex(week => week.start === state.data?.start_date);
}
function updateWeekNavigation(busy = $("#dashboard").getAttribute("aria-busy") === "true") {
  const weeks = reviewWeeks();
  const index = weekIndex(weeks);
  $("#review-older").disabled = busy || index < 0 || index >= weeks.length - 1;
  $("#review-newer").disabled = busy || index <= 0;
  $("#review-latest").disabled = busy || !weeks.length || index === 0;
}
function openReviewWeek(week) {
  if (!week) return;
  if (!week.current) {
    return loadPeriod(week.midweek === false ? "week" : state.period, false, week.start);
  }
  const period = state.period;
  const archive = state.weeks.find(item => item.start === week.start);
  if (period === week.period || state.cache[period]?.start_date === week.start) {
    return loadPeriod(period);
  }
  if (archive && (period === "week" || archive.midweek)) {
    return loadPeriod(period, false, week.start);
  }
  return loadPeriod(week.period);
}
function stepWeek(offset) {
  const weeks = reviewWeeks();
  const index = weekIndex(weeks);
  if (index >= 0) return openReviewWeek(weeks[index + offset]);
}

async function loadReviewWeeks() {
  try {
    const response = await fetch("/api/history/weeks");
    if (!response.ok) throw new Error();
    state.weeks = (await response.json()).weeks;
    setBusy($("#dashboard").getAttribute("aria-busy") === "true");
  } catch {
    toast("Could not load archived weeks.");
  }
}

// IndexedDB preserves CSV bytes (including their original encoding) and analysis per period.
function uploadStore(mode, operation) {
  return new Promise((resolve,reject) => {
    const request = indexedDB.open("life-planning-uploads",1);
    request.onupgradeneeded = () => request.result.createObjectStore("session");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction("session",mode);
      let result;
      try {const task = operation(transaction.objectStore("session")); task.onsuccess = () => {result=task.result;};}
      catch(error) {db.close(); reject(error); return;}
      transaction.oncomplete = () => {db.close(); resolve(result);};
      transaction.onerror = transaction.onabort = () => {db.close(); reject(transaction.error);};
    };
  });
}
function persistUploads() {
  const uploads = Object.fromEntries(Object.keys(state.files).map(period => [period,{file:state.files[period],data:state.cache[period]}]));
  return uploadStore("readwrite",store => store.put({period:state.period,uploads},"current"));
}
async function restoreUploads() {
  try {
    const saved = await uploadStore("readonly",store => store.get("current"));
    if(saved && saved.uploads) {
      for(const period of ["week","midweek"]) {
        const upload = saved.uploads[period];
        if(upload && upload.file instanceof Blob && upload.data && !upload.data.is_demo) {
          state.files[period] = upload.file instanceof File ? upload.file : new File([upload.file],upload.data.filename,{type:"text/csv"});
          state.cache[period] = upload.data;
        }
      }
      if(["week","midweek"].includes(saved.period)) state.period=saved.period;
    }
  } catch(_) {toast("Browser storage is unavailable. Uploaded CSVs will not survive a reload.");}
  try {
    const response=await fetch("/api/shared",{cache:"no-store"});const shared=await response.json();
    if(!response.ok) throw new Error(shared.error);
    if(shared.latest_period) state.period=shared.latest_period;
  } catch(_) {toast("Shared data could not be loaded. Please reload to try again.");}
  return loadPeriod(state.period);
}

async function loadPeriod(period,example=false,archiveWeek="") {
  const current = ++state.request;
  setBusy(true); $("#load-error").hidden = true; $("#load-error").textContent = "";
  try {
    if (archiveWeek) {
      const response = await fetch(`/api/history/weeks/${archiveWeek}/${period}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load this week.");
      if (current !== state.request) return;
      state.period = period;
      state.data = data;
      resetFilters();
      render();
      return;
    }
    let data = example ? null : state.cache[period];
    if(!example) {
      const response=await fetch(`/api/shared/${period}`,{cache:"no-store"});
      if(response.ok) {data=await response.json();state.cache[period]=data;delete state.files[period];}
      else if(response.status!==404) throw new Error("Shared data could not be loaded. Please reload to try again.");
      else if(data && data.shared) {data=null;delete state.cache[period];}
    }
    if(!example && state.files[period] && data && (!data.notes_complete || data.entries.some(entry=>!Array.isArray(entry.note_sections)))) {
      const body=new FormData();body.append("file",state.files[period]);body.append("period",period);
      const response=await fetch("/api/analyze",{method:"POST",body});const refreshed=await response.json();
      if(response.ok) {data=refreshed;state.cache[period]=data;}
    }
    if(!data) {const response = await fetch(`/api/demo/${period}`); data = await response.json(); if(!response.ok) throw new Error(data.error || "Could not load this week."); state.cache[period] = data;}
    if(current !== state.request) return;
    state.period = period; state.data = data; resetFilters(); render();
    try {await persistUploads();} catch(_) {toast("Browser storage is unavailable. Uploaded CSVs will not survive a reload.");}
  } catch(error) {if(current === state.request) {$("#load-error").textContent = tr(archiveWeek ? error.message : `${error.message} You can upload your CSV to get started.`); $("#load-error").hidden = !["overview","log"].includes(state.view);}}
  finally {if(current === state.request) setBusy(false);}
}
function render() {
  if(!state.data) return;
  if(!state.data.archive_week) {
    state.currentWeek = {start: state.data.start_date, period: state.data.period, current: true};
  }
  updateWeekNavigation();
  const data = state.data;
  $$("[data-period]").forEach(button => {const selected = button.dataset.period === state.period; button.classList.toggle("selected",selected); button.setAttribute("aria-pressed",String(selected));});
  $("#upload-period").value = state.period;
  $("#date-range").textContent = weekRangeLabel(data.start_date, data.end_date);
  const source = data.archive_week ? tr("Archived week") : data.is_demo ? tr("Example dataset") : data.filename;
  const entryCount = tr(`${data.entry_count} ${data.entry_count === 1 ? "entry" : "entries"}`);
  $("#source-label").textContent = `${source} · ${entryCount}`;
  if(data.shared) $("#source-label").textContent += ` · ${tr("Shared CSV")}`;
  $("#source-label").title = data.filename + (data.shared ? ` · ${tr("Shared CSV")} · ${new Date(data.shared_updated_at).toLocaleString(language === "zh-TW" ? "zh-TW" : "en-US")}` : "");
  $("#load-example").hidden = data.is_demo || !!data.archive_week;
  $("#nav-count").textContent = tr(data.entry_count);
  $("#total-hours").textContent = tr(hours(data.total_minutes));
  $("#average-hours").textContent = tr(hours(data.average_minutes));
  $("#entries-caption").textContent = tr(`${data.entry_count} entries in ${data.day_count} days`);
  $("#days-caption").textContent = tr(`Across ${data.day_count} calendar days · ${data.logged_days} logged`);
  const top = data.categories[0];
  $("#top-category").textContent = tr(label(top.name));
  $("#top-category").title = top.name;
  $("#top-caption").replaceChildren(swatch(color(top)),document.createTextNode(tr(`${hours(top.minutes)} hrs · ${top.percent.toFixed(1)}% of logged time`)));
  $("#category-count").textContent = tr(data.active_categories);
  $("#all-count").textContent = tr(data.categories.length);
  $("#donut-hours").textContent = tr(hours(data.total_minutes));
  let cumulative = 0;
  const active = data.categories.filter(category => category.minutes > 0);
  const gradient = active.map(category => {const start = cumulative; cumulative += category.percent; return `${color(category)} ${start}% ${cumulative}%`;});
  $("#donut").style.background = `conic-gradient(${gradient.join(",")})`;
  $("#donut").setAttribute("aria-label",active.map(category => language === "zh-TW" ? `${label(category.name)}：${hours(category.minutes)} 小時，${category.percent.toFixed(1)}%` : `${label(category.name)}: ${hours(category.minutes)} hours, ${category.percent.toFixed(1)} percent`).join("; "));
  $("#donut-legend").replaceChildren(...active.map(category => {const item = element("div","legend-item"); item.title = `${label(category.name)} · ${hours(category.minutes)}h`; item.append(swatch(color(category)),element("span","legend-text",label(category.name))); return item;}));
  renderDaily(); renderBreakdown(); renderFilters(); renderLog();
  $("#data-note-title").textContent = tr(data.overlap_minutes ? "A note on overlapping time" : "About these numbers");
  $("#data-note-copy").textContent = tr(data.overlap_minutes ? `${hours(data.occupied_minutes)}h occupied · ${hours(data.total_minutes)}h logged` : "Time ranges, categories & overlaps");
  const warnings = element("ul"); data.warnings.forEach(warning => warnings.append(element("li",null,warning)));
  $("#method-warnings").replaceChildren(warnings); $("#method-warnings").hidden = !data.warnings.length;
}
function renderDaily() {
  const data = state.data;
  const ceiling = Math.max(4,Math.ceil(Math.max(...data.days.map(day => day.minutes / 60)) / 4) * 4);
  const lines = element("div","chart-lines");
  for(let i=4;i>=0;i--) {const line = element("div","chart-line"); line.append(element("span",null,`${ceiling * i / 4}${language === "zh-TW" ? "" : "h"}`)); lines.append(line);}
  const bars = element("div","chart-bars");
  data.days.forEach(day => {
    const button = element("button","day-column"); button.type = "button";
    const summary = data.categories.filter(category => day.categories[category.name]).map(category => `${label(category.name)} ${hours(day.categories[category.name])}${language === "zh-TW" ? " 小時" : "h"}`).join("; ");
    button.title = summary || tr("No entries logged"); button.setAttribute("aria-label",language === "zh-TW" ? `${dayLabel(day.label)}，${dateLabel(day.date)}：${hours(day.minutes)} 小時。${summary}。查看紀錄。` : `${day.label}, ${dateLabel(day.date)}: ${hours(day.minutes)} hours. ${summary}. View entries.`);
    const stack = element("div",day.has_entries ? "bar-stack" : "bar-stack no-log"); stack.style.height = `${day.minutes / 60 / ceiling * 100}%`;
    data.categories.forEach(category => {if(day.categories[category.name]) {const segment = element("span","bar-segment"); segment.style.backgroundColor = color(category); segment.style.height = `${day.categories[category.name] / day.minutes * 100}%`; stack.append(segment);}});
    const dayText = element("span","day-label",dayLabel(day.label)); dayText.append(element("small",null,dateLabel(day.date,{day:"numeric"})));
    button.append(element("span","bar-total",day.has_entries ? hours(day.minutes) : "—"),stack,dayText);
    button.addEventListener("click",() => {$("#day-filter").value = day.date; $("#category-filter").value = ""; $("#search").value = ""; showView("log");});
    bars.append(button);
  });
  $("#daily-chart").replaceChildren(lines,bars);
  const highest = [...data.days].sort((a,b) => b.minutes-a.minutes)[0];
  const peak = element("span",null,"Most logged: "); peak.append(element("strong",null,`${dayLabel(highest.label)} · ${hours(highest.minutes)}${language === "zh-TW" ? " 小時" : "h"}`));
  const occupied = element("span",null,"Occupied time: "); occupied.append(element("strong",null,`${hours(data.occupied_minutes)}${language === "zh-TW" ? " 小時" : "h"}`));
  $("#rhythm-summary").replaceChildren(peak,occupied);
}
function renderBreakdown() {
  const biggest = state.data.categories[0].minutes;
  $("#category-breakdown").replaceChildren(...state.data.categories.map(category => {
    const row = element("button",category.minutes ? "category-row" : "category-row zero-category"); row.type = "button";
    const categoryCell = element("span"); const name = element("span","category-name"); name.append(swatch(color(category)),document.createTextNode(label(category.name)));
    const bar = element("span","category-bar"); const fill = element("span"); fill.style.width = `${category.minutes / biggest * 100}%`; fill.style.backgroundColor = color(category); bar.append(fill); categoryCell.append(name,bar);
    const duration = element("span","category-hour",hours(category.minutes)); duration.append(element("small",null,language === "zh-TW" ? " 小時" : "h"));
    row.append(categoryCell,duration,element("span","category-percent",`${category.percent.toFixed(1)}%`));
    row.setAttribute("aria-label",language === "zh-TW" ? `${label(category.name)}：${hours(category.minutes)} 小時。查看紀錄。` : `${label(category.name)}: ${hours(category.minutes)} hours. View entries.`);
    row.addEventListener("click",() => {$("#category-filter").value = category.name; $("#day-filter").value = ""; $("#search").value = ""; showView("log");});
    return row;
  }));
}
function renderFilters() {
  const selectedCategory = $("#category-filter").value,selectedDay = $("#day-filter").value;
  $("#category-filter").replaceChildren(element("option",null,"All categories"),...state.data.categories.map(category => {const option = element("option",null,label(category.name)); option.value = category.name; return option;}));
  $("#category-filter").firstChild.value = ""; $("#category-filter").value = selectedCategory;
  $("#day-filter").replaceChildren(element("option",null,"All days"),...state.data.days.map(day => {const option = element("option",null,`${dayLabel(day.label)} · ${dateLabel(day.date)}`); option.value = day.date; return option;}));
  $("#day-filter").firstChild.value = ""; $("#day-filter").value = selectedDay;
}
function resetFilters() {$("#search").value = ""; $("#category-filter").value = ""; $("#day-filter").value = "";}
function activityCell(entry) {
  const cell=element("td","activity-note");
  const text=entry.notes || tr(`${entry.categories.map(label).join(" / ")} session`);
  const normalized=ActivityContent.normalize(text);
  if(normalized.length > 180 || normalized.split("\n").length > 3) {
    const preview=element("p","activity-preview"); preview.textContent=normalized.replace(/^\s*(?:={4,}|-{4,}|_{4,})\s*$/gm," ").trim();
    const button=element("button","activity-read", "Read activity");
    button.type="button"; button.setAttribute("aria-label",tr("Read activity")); button.addEventListener("click",()=>openActivity(entry,text));
    cell.append(preview,button);
  } else cell.append(ActivityContent.render(text));
  return cell;
}
function openContentReader({id,title,meta,context,text,content=null,className=""}) {
  let dialog=$("#"+id);
  const titleId=id.replace(/-dialog$/,"-title");
  if(!dialog) {
    dialog=element("dialog",`glass activity-reader ${className}`.trim());dialog.id=id;
    dialog.setAttribute("aria-labelledby",titleId);document.body.append(dialog);
    dialog.addEventListener("click",event=>{if(event.target===dialog){const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();}});
  }
  const header=element("div","activity-reader-header");
  const heading=element("h2",null,title);heading.id=titleId;
  const close=element("button","activity-reader-close","Close");close.type="button";close.addEventListener("click",()=>dialog.close());
  header.append(heading,close);
  const metadata=element("div","activity-reader-meta");metadata.textContent=meta;
  const body=element("div","activity-reader-body");body.append(content || ActivityContent.render(text));
  const scroll=element("div","activity-reader-scroll");scroll.tabIndex=0;scroll.setAttribute("aria-labelledby",titleId);
  scroll.append(metadata);if(context)scroll.append(context);scroll.append(body);
  dialog.replaceChildren(header,scroll);dialog.showModal();scroll.scrollTop=0;
}
function categoryTag(name, categories) {
  const tag = element("span", "category-tag");
  const category = categories.find(item => item.name === name);
  if (category) tag.append(swatch(color(category)));
  tag.append(document.createTextNode(label(name)));
  return tag;
}
function openActivity(entry,text,categories=state.data.categories) {
  const tags=element("div","category-tags");
  tags.append(...entry.categories.map(name => categoryTag(name, categories)));
  if (entry.sources) {
    const files = element("small", "history-sources");
    files.append(element("strong", null, "Source files"), document.createTextNode(entry.sources.join(" · ")));
    tags.append(files);
  }
  const sections=Array.isArray(entry.note_sections)?entry.note_sections:[];
  const content=element("div","activity-note-groups");
  if(sections.length>1){
    for(const note of sections){
      const section=element("section","activity-category-section");
      const heading=element("h3","activity-section-category");
      const category=categories.find(category=>category.name===note.category);
      if(category)heading.append(swatch(color(category)));
      heading.append(document.createTextNode(label(note.category)));
      section.append(heading,ActivityContent.render(note.text,{technicalLists:true}));content.append(section);
    }
  }else content.append(ActivityContent.render(sections[0]?.text || text,{technicalLists:true}));
  const day = dateLabel(entry.date, entry.sources ? {year:"numeric", month:"short", day:"numeric"} : undefined);
  const end = entry.date === entry.end_date ? entry.end : `${dateLabel(entry.end_date)} ${entry.end}`;
  openContentReader({id:"activity-dialog",title:"Activity details",meta:`${dayLabel(entry.day)} · ${day} · ${entry.start} – ${end}`,context:tags,text,content,className:"activity-detail-reader"});
}

function renderLog() {
  if(!state.data) return;
  const query = $("#search").value.trim().toLowerCase(),selectedCategory = $("#category-filter").value,selectedDay = $("#day-filter").value;
  const entries = state.data.entries.filter(entry => (!selectedCategory || entry.categories.includes(selectedCategory)) && (!selectedDay || entry.date <= selectedDay && entry.end_date >= selectedDay && !(entry.end_date === selectedDay && entry.end === "00:00")) && (!query || `${entry.notes} ${entry.categories.map(label).join(" ")} ${entry.date} ${entry.start}`.toLowerCase().includes(query)));
  $("#log-count").textContent = tr(`${entries.length} ${entries.length === 1 ? "ENTRY" : "ENTRIES"}`);
  $("#log-body").replaceChildren(...entries.map(entry => {
    const row = element("tr"); const day = element("td",null,dayLabel(entry.day)); day.append(element("small",null,dateLabel(entry.date)));
    const time = element("td",null,`${entry.start} – ${entry.end}`); if(entry.date !== entry.end_date) time.append(element("small",null,`Ends ${dateLabel(entry.end_date)}`));
    const tags = element("td"); const wrapper = element("div","category-tags");
    wrapper.append(...entry.categories.map(name => categoryTag(name, state.data.categories))); tags.append(wrapper);
    const activity = activityCell(entry);
    const minutes = selectedCategory ? entry.allocated_minutes : entry.minutes;
    const duration = element("td",null,hours(minutes)); duration.dataset.label = tr("HOURS"); if(entry.categories.length > 1) duration.append(element("small",null,selectedCategory ? "allocated share" : "split evenly")); row.append(day,time,tags,activity,duration); return row;
  }));
  if(!entries.length) {const row = element("tr"); const cell = element("td","empty-table","No entries match these filters. Try another category or clear your search."); cell.colSpan=5; row.append(cell); $("#log-body").append(row);}
  $("#log-note").textContent = tr(state.data.is_demo ? "Example activity notes are omitted. Upload your CSV to explore your own activity details." : "Multi-category time is allocated equally. Category filters show the allocated share; an overnight entry appears on each day it touches, with its full duration shown.");
}
function showView(view, navigate=true) {
  if (navigate && state.view !== view) {
    const path = {calendar:"/calendar", history:"/history"}[view] || "/";
    history.pushState({view}, "", path);
  }
  state.view = view;
  document.body.classList.toggle("calendar-page",view === "calendar");
  document.body.classList.toggle("log-page",view === "log");
  document.body.classList.toggle("history-page",view === "history");
  const weekly = view === "overview" || view === "log";
  $(".period-toolbar").hidden = !weekly; $(".source-row").hidden = !weekly; $(".page-actions").hidden = !weekly;
  $("#load-error").hidden = !weekly || !$("#load-error").textContent;
  $$(".view-section").forEach(section => {section.hidden = section.id !== `${view}-view`;});
  $$("[data-view]").forEach(button => {const active = button.dataset.view === view; button.classList.toggle("active",active); if(active) button.setAttribute("aria-current","page"); else button.removeAttribute("aria-current");});
  const headings = {overview:["Weekly time overview",""],log:["Time log","Explore the entries that make up your week."],history:["Log history","Choose a day to review its activities. Filter by keyword or category."],calendar:["Task Milestones","Turn your plans into weekly milestones."]};
  $("#page-title").textContent = tr(headings[view][0]);
  document.title = `${$("#page-title").textContent} · ${language === "zh-TW" ? "人生規劃分析" : "Life Planning Analysis"}`;
  $("#page-subtitle").textContent = tr(headings[view][1]);
  $("#page-subtitle").hidden = !headings[view][1];
  if(view === "log") renderLog();
  if(view === "calendar") CalendarTracker.open();
  if(view === "history") LogHistory.open();
}
function updateTemplateDownloads() {
  const input = $("#template-date"), chosen = input.value;
  const valid = input.checkValidity();
  input.setAttribute("aria-invalid", String(!valid));
  $("#template-date-error").hidden = valid;
  for (const period of ["midweek", "week"]) {
    const link = $("#template-" + period);
    link.setAttribute("aria-disabled", String(!valid)); link.tabIndex = valid ? 0 : -1;
    if (valid) link.href = `/api/template/${period}?start=${encodeURIComponent(chosen)}`;
    else link.removeAttribute("href");
  }
}
function prepareTemplateDownloads() {
  if (!$("#template-date").value) {
    const parts = new Intl.DateTimeFormat("en", {timeZone:"Asia/Taipei", year:"numeric", month:"2-digit", day:"2-digit"}).formatToParts(new Date());
    const today = ["year","month","day"].map(type => parts.find(part => part.type === type).value).join("-");
    const sunday = new Date(`${today}T00:00:00Z`);
    sunday.setUTCDate(sunday.getUTCDate() - sunday.getUTCDay());
    $("#template-date").value = sunday.toISOString().slice(0,10);
  }
  updateTemplateDownloads();
}
function openUpload() {
  $("#upload-period").value = state.period; $("#upload-error").hidden = true;
  $("#upload-dialog").showModal(); $("#upload-dialog").scrollTop = 0;
}
function openTemplates() {
  prepareTemplateDownloads();
  $("#template-dialog").showModal();
}
function selectFile(file) {
  if(!file) return;
  const error = !file.name.toLowerCase().endsWith(".csv") ? "Choose a .csv file." : file.size > 5*1024*1024 ? "Choose a CSV under 5 MB." : null;
  $("#upload-error").hidden = !error; $("#upload-error").textContent = tr(error || "");
  state.file = error ? null : file; $("#analyze-button").disabled = !!error; $("#file-label").textContent = tr(error ? "Choose another CSV" : file.name);
}
function exportSummary() {
  if(!state.data) return;
  if(state.data.archive_week) {
    location.href = `/api/history/weeks/${state.data.archive_week}/${state.period}?download=1`;
    return;
  }
  const form = element("form"); form.method = "POST"; form.action = "/api/export"; form.enctype = "multipart/form-data"; form.hidden = true;
  const fields = {period:state.period,colors:"{}"};
  if(state.data.is_demo) fields.demo = state.period;
  else if(state.data.shared) fields.shared="true";
  else {const input = element("input"); input.type="file"; input.name="file"; const transfer = new DataTransfer(); transfer.items.add(state.files[state.period]); input.files = transfer.files; form.append(input);}
  Object.entries(fields).forEach(([name,value]) => {const input = element("input"); input.type="hidden"; input.name=name; input.value=value; form.append(input);});
  document.body.append(form); form.submit(); form.remove();
}
$$("[data-view]").forEach(button => button.addEventListener("click",() => showView(button.dataset.view)));
$$("[data-period]").forEach(button => button.addEventListener("click",() => loadPeriod(button.dataset.period, false, state.data?.archive_week)));
$("#review-older").addEventListener("click",() => stepWeek(1));
$("#review-newer").addEventListener("click",() => stepWeek(-1));
$("#review-latest").addEventListener("click",() => openReviewWeek(reviewWeeks()[0]));
["#upload-open","#sidebar-upload"].forEach(selector => $(selector).addEventListener("click",openUpload));
$("#template-open").addEventListener("click", openTemplates);
$("#template-date").addEventListener("change", updateTemplateDownloads);
["#method-open","#data-note-open"].forEach(selector => $(selector).addEventListener("click",() => $("#method-dialog").showModal()));
$$(".close-dialog").forEach(button => button.addEventListener("click",() => button.closest("dialog").close()));
$$("dialog").forEach(dialog => dialog.addEventListener("click",event => {if(event.target === dialog){const rect = dialog.getBoundingClientRect(); if(event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();}}));
$("#see-log").addEventListener("click",() => {resetFilters(); showView("log");});
$("#export").addEventListener("click",exportSummary);
$("#load-example").addEventListener("click",() => {delete state.cache[state.period]; delete state.files[state.period]; loadPeriod(state.period,true);});
$("#search").addEventListener("input",renderLog); $("#category-filter").addEventListener("change",renderLog); $("#day-filter").addEventListener("change",renderLog);
$("#clear-filters").addEventListener("click",() => {resetFilters(); renderLog();});

$("#csv-file").addEventListener("change",event => selectFile(event.target.files[0]));
["dragenter","dragover"].forEach(type => $("#drop-zone").addEventListener(type,event => {event.preventDefault(); $("#drop-zone").classList.add("dragging");}));
$("#drop-zone").addEventListener("dragleave",() => $("#drop-zone").classList.remove("dragging"));
$("#drop-zone").addEventListener("drop",event => {event.preventDefault(); $("#drop-zone").classList.remove("dragging"); selectFile(event.dataTransfer.files[0]);});
$("#upload-form").addEventListener("submit",async event => {
  event.preventDefault(); if(!state.file) return;
  const button = $("#analyze-button"); button.disabled=true; button.textContent=tr("Finding your perspective…"); $("#upload-error").hidden=true;
  const period = $("#upload-period").value; const body = new FormData(); body.append("file",state.file); body.append("period",period); body.append("share","true");
  try{const response = await fetch("/api/analyze",{method:"POST",body}); const data = await response.json(); if(!response.ok) throw new Error(data.error || "Analysis failed. Try again."); ++state.request; state.cache[period]=data; state.files[period]=state.file; state.data=data; state.period=period; resetFilters(); render(); setBusy(false); showView("overview"); $("#upload-dialog").close(); toast("CSV saved. Other devices can reload to see the latest analysis."); try {await persistUploads();} catch(_) {toast("Browser storage is unavailable. Uploaded CSVs will not survive a reload.");}}
  catch(error){$("#upload-error").textContent=tr(error.message); $("#upload-error").hidden=false;}
  finally{button.disabled=false; button.textContent=tr("Analyze my time →");}
});
$$("[data-language]").forEach(button => button.addEventListener("click",() => {
  language = button.dataset.language;
  try {localStorage.setItem("life-planning-language",language);} catch (_) {}
  applyLanguage();
  if(!state.file) $("#file-label").textContent = tr("Choose a CSV or drop it here");
  render(); CalendarTracker.render(); showView(state.view);
}));
CalendarTracker.init();
LogHistory.init();
function restoreView() {
  const view = {"/calendar":"calendar", "/history":"history"}[location.pathname];
  showView(view || (history.state?.view === "log" ? "log" : "overview"), false);
}
window.addEventListener("popstate",restoreView);
restoreView();
restoreUploads();
loadReviewWeeks();
