"use strict";

const CONFIG_PATH = "config.json";
const elements = {
  form: document.querySelector("#task-form"),
  title: document.querySelector("#task-title"),
  description: document.querySelector("#task-description"),
  submit: document.querySelector("#task-submit"),
  cancelEdit: document.querySelector("#cancel-edit"),
  taskList: document.querySelector("#task-list"),
  status: document.querySelector("#status-message"),
  count: document.querySelector("#task-count"),
  heading: document.querySelector("#form-heading")
};

let config = null;
let editingTaskId = null;
let tasks = [];

function showMessage(message, kind = "info") {
  elements.status.textContent = message;
  elements.status.className = `status-message status-${kind}`;
}

function setLoading(isLoading, message = "Loading tasks…") {
  elements.taskList.setAttribute("aria-busy", String(isLoading));
  if (isLoading) showMessage(message, "info");
}

async function loadConfig() {
  const response = await fetch(CONFIG_PATH, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Could not load config.json. Make sure it is in the project root.");
  }

  const loadedConfig = await response.json();
  if (!loadedConfig.supabaseUrl || !loadedConfig.supabasePublishableKey) {
    throw new Error("Add your Supabase project URL and public publishable key to config.json, then reload this page.");
  }
  if (loadedConfig.tableName !== "tasks") {
    throw new Error('The tableName in config.json must be "tasks".');
  }

  return loadedConfig;
}

function getTasksUrl(query = "") {
  const baseUrl = config.supabaseUrl.replace(/\/+$/, "");
  const table = encodeURIComponent(config.tableName);
  return `${baseUrl}/rest/v1/${table}${query}`;
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      apikey: config.supabasePublishableKey,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {})
    }
  });

  if (!response.ok) {
    const details = await response.text();
    let explanation = details;
    try {
      const errorBody = JSON.parse(details);
      explanation = errorBody.message || errorBody.details || details;
    } catch {
      // Keep the response text when the server did not return JSON.
    }
    throw new Error(explanation || `Request failed with HTTP ${response.status}.`);
  }

  if (response.status === 204) return null;
  const responseText = await response.text();
  return responseText ? JSON.parse(responseText) : null;
}

async function getAllTasks() {
  return apiRequest(getTasksUrl("?select=*"));
}

async function getTaskById(id) {
  const query = new URLSearchParams({ id: `eq.${id}`, select: "*" });
  const matchingTasks = await apiRequest(getTasksUrl(`?${query.toString()}`));
  return matchingTasks[0] || null;
}

async function createTask(task) {
  return apiRequest(getTasksUrl(), {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(task)
  });
}

async function updateTask(id, changes) {
  const query = new URLSearchParams({ id: `eq.${id}` });
  return apiRequest(getTasksUrl(`?${query.toString()}`), {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(changes)
  });
}

async function deleteTask(id) {
  const query = new URLSearchParams({ id: `eq.${id}` });
  return apiRequest(getTasksUrl(`?${query.toString()}`), { method: "DELETE" });
}

function makeElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function makeActionButton(label, className, accessibleLabel) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `task-action ${className}`;
  button.textContent = label;
  button.setAttribute("aria-label", accessibleLabel);
  return button;
}

function renderTasks() {
  elements.taskList.replaceChildren();
  elements.count.textContent = `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}`;

  if (tasks.length === 0) {
    const emptyState = makeElement("div", "empty-state");
    emptyState.append(
      makeElement("span", "empty-icon", "✓"),
      makeElement("h3", "", "Nothing on your list yet"),
      makeElement("p", "", "Add a task using the form and it will appear here.")
    );
    elements.taskList.append(emptyState);
    return;
  }

  for (const task of tasks) {
    const card = makeElement("article", `task-item${task.completed ? " is-complete" : ""}`);
    card.dataset.id = String(task.id);

    const content = makeElement("div", "task-content");
    const title = makeElement("h3", "task-title", task.title);
    const description = makeElement("p", "task-description", task.description || "No description provided.");
    const status = makeElement("span", "task-status", task.completed ? "Completed" : "In progress");
    content.append(title, description, status);

    const actions = makeElement("div", "task-actions");
    const toggleLabel = task.completed ? "Mark incomplete" : "Mark complete";
    actions.append(
      makeActionButton(toggleLabel, "toggle-task", `${toggleLabel}: ${task.title}`),
      makeActionButton("Edit", "edit-task", `Edit ${task.title}`),
      makeActionButton("Delete", "delete-task", `Delete ${task.title}`)
    );

    card.append(content, actions);
    elements.taskList.append(card);
  }
}

async function refreshTasks(message = "Tasks loaded.") {
  setLoading(true);
  try {
    tasks = await getAllTasks();
    renderTasks();
    showMessage(message, "success");
  } catch (error) {
    showMessage(`Could not load tasks: ${error.message}`, "error");
    elements.taskList.replaceChildren();
  } finally {
    elements.taskList.setAttribute("aria-busy", "false");
  }
}

function resetForm() {
  editingTaskId = null;
  elements.form.reset();
  elements.submit.textContent = "Add task";
  elements.heading.textContent = "Create a task";
  elements.cancelEdit.hidden = true;
}

async function beginEditing(id) {
  showMessage("Loading task…", "info");
  try {
    const task = await getTaskById(id);
    if (!task) throw new Error("This task could not be found. Refresh the list and try again.");
    editingTaskId = task.id;
    elements.title.value = task.title;
    elements.description.value = task.description || "";
    elements.submit.textContent = "Save changes";
    elements.heading.textContent = "Edit task";
    elements.cancelEdit.hidden = false;
    elements.title.focus();
    showMessage("Task loaded. Update the fields and save your changes.", "success");
  } catch (error) {
    showMessage(`Could not open task: ${error.message}`, "error");
  }
}

elements.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const title = elements.title.value.trim();
  const description = elements.description.value.trim();
  if (!title) {
    elements.title.focus();
    showMessage("Enter a title before saving the task.", "error");
    return;
  }

  elements.submit.disabled = true;
  showMessage(editingTaskId === null ? "Adding task…" : "Saving task…", "info");
  try {
    if (editingTaskId === null) {
      await createTask({ title, description, completed: false });
      resetForm();
      await refreshTasks("Task added and saved.");
    } else {
      const id = editingTaskId;
      await updateTask(id, { title, description });
      resetForm();
      await refreshTasks("Task changes saved.");
    }
  } catch (error) {
    showMessage(`Could not save task: ${error.message}`, "error");
  } finally {
    elements.submit.disabled = false;
  }
});

elements.cancelEdit.addEventListener("click", () => {
  resetForm();
  showMessage("Edit cancelled.", "info");
});

elements.taskList.addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const card = button.closest(".task-item");
  if (!card) return;
  const { id } = card.dataset;

  if (button.classList.contains("edit-task")) {
    await beginEditing(id);
    return;
  }

  const task = tasks.find((item) => String(item.id) === id);
  if (!task) {
    showMessage("This task is no longer in the list. Refresh and try again.", "error");
    return;
  }

  button.disabled = true;
  try {
    if (button.classList.contains("toggle-task")) {
      showMessage("Updating task status…", "info");
      await updateTask(id, { completed: !task.completed });
      await refreshTasks(task.completed ? "Task marked incomplete." : "Task marked complete.");
    } else if (button.classList.contains("delete-task")) {
      showMessage("Deleting task…", "info");
      await deleteTask(id);
      if (String(editingTaskId) === id) resetForm();
      await refreshTasks("Task deleted.");
    }
  } catch (error) {
    showMessage(`Could not update task: ${error.message}`, "error");
  } finally {
    button.disabled = false;
  }
});

async function startApplication() {
  setLoading(true, "Connecting to your task list…");
  try {
    config = await loadConfig();
    await refreshTasks("Tasks loaded.");
  } catch (error) {
    elements.taskList.setAttribute("aria-busy", "false");
    showMessage(error.message, "error");
  }
}

startApplication();
