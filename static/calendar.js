"use strict";
// All three task views render the same server-validated task collection.
const CalendarTracker = (() => {
  const model = {tasks: [], selected: null, tab: "tracker", loaded: false, busy: false, editing: null, deleting: null};
  const drafts = new Map();
  const editingMilestones = new Set();
  const summaryDrafts = new Map();
  const editingSummaries = new Set();
  const taskSummaryDrafts = new Map();
  const editingTaskSummaries = new Set();
  const statuses = ["⏱️ 尚未開始", "⏳ 進行中", "✅ 完成"];
  const raw = (tag, cls, value) => {const n = element(tag, cls); n.textContent = value; return n;};
  const button = (text, fn, cls = "secondary-button") => {const n = element("button", cls, text); n.type = "button"; n.addEventListener("click", fn); return n;};
  const taskLabel = task => label(task.category);
  const key = (id, week) => `${id}:${week}`;
  const weekLabel = week => language === "zh-TW" ? `第 ${week} 週` : `Week ${week}`;
  const calendarDate = value => dateLabel(value, {year: "numeric", month: "short", day: "numeric"});
  const error = message => {$("#calendar-error").textContent = tr(message); $("#calendar-error").hidden = !message;};
  const announce = message => {$("#calendar-message").textContent = tr(message);};
  function busy(value) {
    model.busy = value;
    $("#calendar-content").setAttribute("aria-busy", String(value));
    $$("#calendar-view button, #calendar-view input, #calendar-view select, #calendar-view textarea, #task-save").forEach(n => {n.disabled = value;});
    $("#calendar-import-submit").disabled = value;
    $$("#calendar-delete-dialog button").forEach(n => {n.disabled = value;});
    $("#calendar-backup-file").disabled = value;
    $("#calendar-download").setAttribute("aria-disabled", String(value));
  }
  async function api(path = "", options = {}) {
    const response = await fetch(`/api/calendar/tasks${path}`, {cache: "no-store", ...options});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not save tasks. Please try again.");
    return data;
  }
  async function refresh() {
    if (model.busy) return;
    busy(true); error("");
    try {model.tasks = (await api()).tasks; model.loaded = true; render(); announce("Tasks refreshed.");}
    catch (e) {error(e.message);}
    finally {busy(false);}
  }
  async function save(task, changes, after = () => {}) {
    if (model.busy) return;
    const focus = document.activeElement?.dataset.calendarFocus;
    busy(true); error("");
    try {
      const data = await api(task ? `/${task.id}` : "", {method: task ? "PATCH" : "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(task ? {...changes, revision: task.revision} : changes)});
      const index = model.tasks.findIndex(t => t.id === data.task.id);
      if (index < 0) model.tasks.push(data.task); else model.tasks[index] = data.task;
      model.loaded = true; after(data.task); render(); announce("Task saved. All views are updated.");
      return true;
    } catch (e) {error(e.message); return false;}
    finally {busy(false); if (focus) document.querySelector(`[data-calendar-focus="${focus}"]`)?.focus();}
  }
  function badge(task) {
    const badge = raw("span", "calendar-status", task.status);
    badge.dataset.status = statuses.indexOf(task.status);
    return badge;
  }
  function confirmDelete(task) {
    if (model.busy) return;
    model.deleting = task;
    $("#calendar-delete-name").textContent = task.title;
    $("#calendar-delete-error").hidden = true;
    $("#calendar-delete-dialog").showModal();
  }
  function deleteButton(task) {return button("Delete task", () => confirmDelete(task), "secondary-button danger-button");}
  function progress(task) {
    const wrap = element("div", "calendar-progress");
    const meter = element("progress"); meter.max = task.expectedWeeks; meter.value = task.completedWeeks;
    meter.setAttribute("aria-label", tr("Completion"));
    wrap.append(meter, raw("span", null, `${task.completion}% · ${task.completedWeeks}/${task.expectedWeeks}`));
    return wrap;
  }
  function taskDates(task) {
    return [task.startDate ? `${tr("Start date")} ${calendarDate(task.startDate)}` : tr("No start date"), task.targetEndDate ? `${tr("Target end date")} ${calendarDate(task.targetEndDate)}` : ""].filter(Boolean).join(" · ");
  }
  function switchTab(tab) {
    model.tab = tab;
    $$("[data-calendar-tab]").forEach(n => {const active = n.dataset.calendarTab === tab; n.setAttribute("aria-selected", String(active)); n.tabIndex = active ? 0 : -1; $("#" + n.getAttribute("aria-controls")).hidden = !active;});
  }
  function empty() {
    const card = element("div", "calendar-empty glass");
    card.append(element("h2", null, "A clear plan starts with one task."), element("p", null, "Add a task, choose its weeks, and write your first milestone."), button("New task", () => edit(), "primary-button"));
    return card;
  }
  function readMilestone(task,milestone,text,summary=false) {
    const context=element("div","category-tags");
    const dates=milestone.startDate?` · ${calendarDate(milestone.startDate)} – ${calendarDate(milestone.endDate)}`:"";
    context.append(raw("span","category-tag",`${weekLabel(milestone.week)}${dates}`),raw("span","category-tag",taskLabel(task)));
    openContentReader({id:summary?"milestone-summary-dialog":"milestone-dialog",title:summary?"Weekly summary":"Milestone details",meta:task.title,context,text,className:summary?"milestone-reader summary-reader":"milestone-reader"});
  }
  function appendMilestoneText(parent,value,{onRead,focusKey,week,readContext,readLabel="Read content",emptyText="Write a clear goal for this week."}) {
    const text=ActivityContent.normalize(value).trim();
    if(text.length>240||text.split("\n").length>5) {
      const preview=text.replace(/^\s*(?:={4,}|-{4,}|_{4,})\s*$/gm,"")
        .replace(/^[ \t]*(?:#{1,6}\s+|[-+*•]\s+)/gm,"")
        .replace(/`([^`\n]+)`/g,"$1").replace(/\*\*([^*\n]+)\*\*/g,"$1")
        .split("\n").map(line=>line.trim()).filter(Boolean).join("\n");
      const read=button(readLabel,onRead,"activity-read milestone-read");
      read.dataset.calendarFocus=focusKey;read.setAttribute("aria-haspopup","dialog");
      read.setAttribute("aria-label",`${tr(readLabel)} · ${readContext || weekLabel(week)}`);
      const characters=Array.from(preview);
      parent.append(raw("p","milestone-preview",characters.slice(0,320).join("")+(characters.length>320?"…":"")),read);
    } else if(text)parent.append(ActivityContent.render(value));
    else parent.append(element("p","milestone-placeholder",emptyText));
  }
  function renderSummary(task,milestone=null) {
    const weekly=milestone!==null;
    const draftKey=weekly?key(task.id,milestone.week):task.id;
    const draftStore=weekly?summaryDrafts:taskSummaryDrafts;
    const editingStore=weekly?editingSummaries:editingTaskSummaries;
    const stored=weekly?milestone.summary:task.summary;
    const title=weekly?"Weekly summary":"Task summary";
    const caption=weekly?weekLabel(milestone.week):task.title;
    const focusId=weekly?`${task.id}-summary-${milestone.week}`:`${task.id}-task-summary`;
    const section=element("section",weekly?"milestone-summary":"milestone-summary task-summary-section");
    const heading=element("div","milestone-summary-heading");
    const titleNode=element(weekly?"h4":"h3",null,title);titleNode.id=`summary-${draftKey}`;
    section.setAttribute("aria-labelledby",titleNode.id);
    const input=element("textarea");input.rows=5;input.maxLength=4000;
    input.value=draftStore.has(draftKey)?draftStore.get(draftKey):(stored||"");
    input.setAttribute("aria-label",`${caption} · ${tr(title)}`);
    input.placeholder=tr(weekly?"Key points, outcomes, and next steps…":"Goals, key outcomes, and next steps…");
    input.addEventListener("input",()=>draftStore.set(draftKey,input.value));
    const editLabel=stored?.trim()?"Edit summary":"Add summary";
    const editSummary=button(editLabel,()=>{
      editingStore.add(draftKey);toggle(true);input.focus();
    },"text-button");
    editSummary.setAttribute("aria-label",`${tr(editLabel)} · ${tr(title)} · ${caption}`);
    editSummary.dataset.calendarFocus=`${focusId}-edit`;
    heading.append(titleNode,editSummary);
    const view=element("div","milestone-summary-view");
    appendMilestoneText(view,input.value,{
      onRead:()=>{
        if(weekly)readMilestone(task,milestone,input.value,true);
        else {
          const context=element("div","category-tags");
          context.append(raw("span","category-tag",taskLabel(task)),raw("span","category-tag",taskDates(task)));
          openContentReader({id:"task-summary-dialog",title:"Task summary",meta:task.title,context,text:input.value,className:"milestone-reader summary-reader"});
        }
      },
      focusKey:`${focusId}-read`,readContext:caption,readLabel:"Read summary",
      emptyText:weekly?"Capture the key points for this milestone.":"Capture the goals and key points for this task."
    });
    const editor=element("div","milestone-summary-editor calendar-field");
    const saveSummary=button("Save summary",async()=>{
      const changes=weekly?{milestone:{week:milestone.week,summary:input.value}}:{summary:input.value};
      if(await save(task,changes,()=>{draftStore.delete(draftKey);editingStore.delete(draftKey);}))
        document.querySelector(`[data-calendar-focus="${focusId}-edit"]`)?.focus();
    });
    saveSummary.dataset.calendarFocus=`${focusId}-save`;
    const cancelSummary=button("Cancel",()=>{
      draftStore.delete(draftKey);editingStore.delete(draftKey);renderTracker();
      document.querySelector(`[data-calendar-focus="${focusId}-edit"]`)?.focus();
    });
    const actions=element("div","milestone-editor-actions");actions.append(saveSummary,cancelSummary);
    editor.append(input,actions);
    function toggle(editing){view.hidden=editing;editor.hidden=!editing;editSummary.hidden=editing;}
    toggle(editingStore.has(draftKey));
    section.append(heading,view,editor);
    return section;
  }
  function renderTracker() {
    const panel = $("#tracker-panel");
    if (!model.tasks.length) {panel.replaceChildren(empty()); return;}
    if (!model.tasks.some(t => t.id === model.selected)) model.selected = model.tasks[0].id;
    const task = model.tasks.find(t => t.id === model.selected);
    const selectLabel = element("label", "calendar-field calendar-task-picker", "Choose task");
    const select = element("select"); select.id = "calendar-task-select";
    for (const t of model.tasks) {const option = raw("option", null, t.title); option.value = t.id; select.append(option);}
    select.value = task.id; select.addEventListener("change", () => {model.selected = select.value; renderTracker();}); selectLabel.append(select);
    const header = element("article", "calendar-task-heading glass");
    const info = element("div", "calendar-task-info");
    const dates = element("dl", "calendar-task-dates");
    for (const [caption, value] of [["Start date", task.startDate], ["Target end date", task.targetEndDate]]) {
      const detail = element("div"), valueNode = element("dd");
      if (value) {
        const time = raw("time", null, calendarDate(value)); time.dateTime = value; valueNode.append(time);
      } else valueNode.append(element("span", null, "Not set"));
      detail.append(element("dt", null, caption), valueNode); dates.append(detail);
    }
    info.append(raw("p", "calendar-category", taskLabel(task)), raw("h2", null, task.title));
    const summary = element("div", "calendar-task-summary");
    const taskState = element("div", "calendar-task-state"); taskState.append(badge(task), progress(task));
    const actions = element("div", "calendar-task-actions"); actions.append(button("Edit task", () => edit(task)), deleteButton(task));
    summary.append(taskState, actions);
    const overview = element("div", "calendar-task-overview"); overview.append(info, renderSummary(task), dates, summary);
    header.append(selectLabel, overview);
    const grid = element("div", "milestone-grid");
    for (const m of task.milestones.filter(m => m.active)) {
      const form = element("form", "milestone-card glass"); form.dataset.week = m.week;
      const top = element("div", "milestone-top");
      const heading = raw("h3", null, weekLabel(m.week));
      if (m.startDate) heading.append(raw("small", null, `${calendarDate(m.startDate)} – ${calendarDate(m.endDate)}`));
      const doneLabel = element("label", "milestone-check", "Completed");
      const done = element("input"); done.type = "checkbox"; done.checked = m.completed; done.setAttribute("aria-label", `${weekLabel(m.week)} · ${tr("Completed")}`); doneLabel.prepend(done);
      done.dataset.calendarFocus = `${task.id}-done-${m.week}`;
      top.append(heading, doneLabel);
      const field = element("label", "calendar-field", "Milestone details");
      const input = element("textarea"); input.rows = 8; input.maxLength = 4000;
      input.value = drafts.has(key(task.id, m.week)) ? drafts.get(key(task.id, m.week)) : m.description;
      input.setAttribute("aria-label", `${weekLabel(m.week)} · ${tr("Milestone details")}`);
      const resize = () => {input.style.height = "auto"; input.style.height = `${Math.min(640, Math.max(220, input.scrollHeight + 2))}px`;};
      input.addEventListener("input", () => {drafts.set(key(task.id, m.week), input.value); resize();});
      field.append(input);
      const reading = element("div", "milestone-reading");
      const readingTop = element("div", "milestone-reading-heading");
      const edit = button("Edit details", () => {
        editingMilestones.add(key(task.id, m.week)); toggleEditor(true); input.focus();
      }, "text-button");
      edit.dataset.calendarFocus = `${task.id}-edit-${m.week}`;
      readingTop.append(element("span", "milestone-caption", "Milestone details"), edit);
      reading.append(readingTop);
      appendMilestoneText(reading,input.value,{onRead:()=>readMilestone(task,m,input.value),focusKey:`${task.id}-read-${m.week}`,week:m.week});
      const editor = element("div", "milestone-editor");
      const submit = element("button", "secondary-button", "Save milestone"); submit.type = "submit";
      submit.dataset.calendarFocus = `${task.id}-save-${m.week}`;
      const cancel = button("Cancel", () => {
        drafts.delete(key(task.id, m.week)); editingMilestones.delete(key(task.id, m.week));
        renderTracker(); document.querySelector(`[data-calendar-focus="${task.id}-edit-${m.week}"]`)?.focus();
      });
      const editorActions = element("div", "milestone-editor-actions"); editorActions.append(submit, cancel);
      editor.append(field, editorActions);
      function toggleEditor(editing) {
        reading.hidden = editing; editor.hidden = !editing;
        if (editing) requestAnimationFrame(resize);
      }
      toggleEditor(editingMilestones.has(key(task.id, m.week)));
      const saveMilestone = async () => {
        const ok = await save(task, {milestone: {week: m.week, description: input.value}}, () => {
          drafts.delete(key(task.id, m.week)); editingMilestones.delete(key(task.id, m.week));
        });
        if(ok)document.querySelector(`[data-calendar-focus="${task.id}-edit-${m.week}"]`)?.focus();
      };
      form.addEventListener("submit", e => {e.preventDefault(); saveMilestone();});
      done.addEventListener("change",async()=>{if(!await save(task,{milestone:{week:m.week,completed:done.checked}}))done.checked=m.completed;});

      form.append(top,reading,editor,renderSummary(task,m));grid.append(form);
    }
    const note = element("p", "calendar-help", "Use Edit details to update a milestone. Completion checkmarks save immediately.");
    const nodes = [header, note, grid];
    const retained = task.milestones.filter(m => !m.active);
    if (retained.length) {
      const details = element("details", "calendar-retained glass");
      details.append(element("summary", null, "Retained weeks outside the plan"), element("p", null, "These weeks do not count toward progress. Increase expected weeks to restore them."));
      for (const m of retained) {
        details.append(raw("p", null, `${weekLabel(m.week)} · ${m.completed ? "☑" : "☐"} ${m.description || "—"}`));
        if(m.summary?.trim())details.append(raw("p","calendar-retained-summary",`${tr("Weekly summary")}: ${m.summary}`));
      }
      nodes.push(details);
    }
    panel.replaceChildren(...nodes);
  }
  function renderChecklist() {
    const panel = $("#checklist-panel");
    if (!model.tasks.length) {panel.replaceChildren(empty()); return;}
    const table = element("table", "calendar-checklist");
    const head = element("thead"); const header = element("tr");
    ["Task", "Expected weeks", "Completion", "Status", "Details"].forEach(text => header.append(element("th", null, text))); head.append(header);
    const body = element("tbody");
    for (const task of model.tasks) {
      const row = element("tr"); row.dataset.taskId = task.id;
      const name = element("td"); name.append(raw("strong", null, task.title), raw("small", null, taskLabel(task)), raw("small", null, taskDates(task)));
      const weeks = element("td"); weeks.dataset.label = tr("Expected weeks");
      weeks.append(raw("span", "calendar-week-count", task.expectedWeeks), element("span", "calendar-week-unit", task.expectedWeeks === 1 ? "week" : "weeks"));
      const completion = element("td"); completion.dataset.label = tr("Completion"); completion.append(progress(task));
      const status = element("td"); status.dataset.label = tr("Status"); status.append(badge(task));
      const actions = element("td"); actions.append(button("Edit task", () => edit(task)), button("View milestones", () => {model.selected = task.id; switchTab("tracker"); renderTracker();}));
      actions.append(deleteButton(task));
      row.append(name, weeks, completion, status, actions); body.append(row);
    }
    table.append(head, body); const wrap = element("div", "calendar-table-wrap glass"); wrap.append(table); panel.replaceChildren(wrap);
  }
  function renderPipeline() {
    const grid = element("div", "calendar-pipeline");
    for (const [index, status] of statuses.entries()) {
      const tasks = model.tasks.filter(t => t.status === status);
      const column = element("section", "pipeline-column glass"); column.dataset.status = index;
      const heading = raw("h2", null, status); heading.append(raw("span", "pipeline-count", tasks.length)); column.append(heading);
      if (!tasks.length) column.append(element("p", "calendar-help", "No tasks in this stage."));
      for (const task of tasks) {
        const card = element("article", "pipeline-task");
        const actions = element("div", "calendar-task-actions");
        actions.append(button("View milestones", () => {model.selected = task.id; switchTab("tracker"); renderTracker();}, "text-button"), deleteButton(task));
        const dates = element("dl", "pipeline-dates");
        for (const [caption, value] of [["Start date", task.startDate], ["Target end date", task.targetEndDate]]) {
          const row = element("div");
          row.append(element("dt", null, caption), value ? raw("dd", null, calendarDate(value)) : element("dd", null, "Not set"));
          dates.append(row);
        }
        card.append(raw("small", null, taskLabel(task)), raw("h3", null, task.title), dates);
        if (task.overdue) card.append(element("p", "pipeline-overdue", "🔴 Overdue"));
        card.append(progress(task), actions);
        column.append(card);
      }
      grid.append(column);
    }
    $("#pipeline-panel").replaceChildren(grid);
  }
  function render() {
    if (!model.loaded) return;
    renderTracker(); renderChecklist(); renderPipeline(); switchTab(model.tab);
  }
  function edit(task = null) {
    model.editing = task;
    $("#calendar-task-title").textContent = tr(task ? "Edit task" : "New task");
    $("#task-title").value = task?.title || "";
    $("#task-category").value = task?.category || "INDIVIDUAL-LEARNING";
    $("#task-start").value = task?.startDate || "";
    $("#task-weeks").value = task?.expectedWeeks || 4;
    updateTargetDate();
    $("#task-form-error").hidden = true;
    $("#calendar-task-dialog").showModal();
  }
  function updateTargetDate() {
    const start = $("#task-start").value, weeks = Number($("#task-weeks").value);
    let end = "";
    if (start && Number.isInteger(weeks) && weeks >= 1 && weeks <= 104) {
      const finalDay = new Date(`${start}T00:00:00Z`);
      finalDay.setUTCDate(finalDay.getUTCDate() + weeks * 7 - 1);
      if (!Number.isNaN(finalDay.getTime()) && finalDay.getUTCFullYear() <= 9999) end = finalDay.toISOString().slice(0,10);
    }
    $("#task-end").value = end;
  }
  function init() {
    $("#calendar-delete-dialog").addEventListener("cancel", e => {if (model.busy) e.preventDefault();});
    $("#calendar-delete-form").addEventListener("submit", async e => {
      e.preventDefault(); if(model.busy || !model.deleting) return;
      const task = model.deleting;
      busy(true); error(""); $("#calendar-delete-error").hidden = true;
      try {
        model.tasks = (await api(`/${task.id}`, {method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({revision:task.revision})})).tasks;
        for (const draftKey of drafts.keys()) if(draftKey.startsWith(`${task.id}:`)) drafts.delete(draftKey);
        for (const draftKey of summaryDrafts.keys()) if(draftKey.startsWith(`${task.id}:`)) summaryDrafts.delete(draftKey);
        for (const editKey of editingMilestones) if(editKey.startsWith(`${task.id}:`)) editingMilestones.delete(editKey);
        for (const editKey of editingSummaries) if(editKey.startsWith(`${task.id}:`)) editingSummaries.delete(editKey);
        taskSummaryDrafts.delete(task.id);editingTaskSummaries.delete(task.id);
        if(model.selected === task.id) model.selected = null;
        model.deleting = null; render(); announce("Task deleted. All views are updated.");
        $("#calendar-delete-dialog").close();
      } catch(e) {$("#calendar-delete-error").textContent = tr(e.message); $("#calendar-delete-error").hidden = false;}
      finally {busy(false); if(!model.deleting) $("#calendar-add").focus();}
    });
    ["#task-start", "#task-weeks"].forEach(selector => {
      $(selector).addEventListener("input", updateTargetDate);
      $(selector).addEventListener("change", updateTargetDate);
    });
    $("#calendar-add").addEventListener("click", () => edit());
    $("#calendar-refresh").addEventListener("click", refresh);
    $("#calendar-download").addEventListener("click", e => {if(model.busy) e.preventDefault();});
    $("#calendar-import").addEventListener("click", () => {
      $("#calendar-import-form").reset(); $("#calendar-import-error").hidden = true;
      $("#calendar-import-dialog").showModal();
    });
    $("#calendar-import-form").addEventListener("submit", async e => {
      e.preventDefault(); if(model.busy) return;
      const file = $("#calendar-backup-file").files[0];
      const message = !file || !file.name.toLowerCase().endsWith(".csv") ? "Choose a task backup .csv file." : file.size > 5 * 1024 * 1024 ? "Choose a task backup CSV under 5 MB." : "";
      const showError = value => {$("#calendar-import-error").textContent = tr(value); $("#calendar-import-error").hidden = !value;};
      showError(message); if(message) return;
      const body = new FormData(); body.append("file",file);
      busy(true); error(""); showError("");
      $("#calendar-import-submit").textContent = tr("Importing tasks…");
      try {
        const response = await fetch("/api/calendar/import",{method:"POST",body});
        const data = await response.json(); if(!response.ok) throw new Error(data.error || "Task import failed. Please try again.");
        model.tasks = data.tasks; model.loaded = true;
        if (!model.selected && data.importedIds.length) model.selected = data.importedIds[0];
        render(); announce(`Imported ${data.importedCount} tasks. Your task list is updated.`);
        $("#calendar-import-dialog").close();
      } catch(e) {showError(e.message);}
      finally {busy(false); $("#calendar-import-submit").textContent = tr("Append tasks");}
    });
    const tabs = $$("[data-calendar-tab]");
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => switchTab(tab.dataset.calendarTab));
      tab.addEventListener("keydown", e => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
        e.preventDefault();
        const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (index + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
        tabs[next].click(); tabs[next].focus();
      });
    });
    $("#calendar-task-form").addEventListener("submit", async e => {
      e.preventDefault(); const form = e.currentTarget;
      const changes = Object.fromEntries(new FormData(form)); changes.expectedWeeks = Number(changes.expectedWeeks);
      $("#task-form-error").hidden = true;
      if (await save(model.editing, changes, task => {model.selected = task.id;})) $("#calendar-task-dialog").close();
      else {$("#task-form-error").textContent = $("#calendar-error").textContent; $("#task-form-error").hidden = false;}
    });
  }
  return {init, render, open: () => {if (!model.loaded) refresh();}};
})();
