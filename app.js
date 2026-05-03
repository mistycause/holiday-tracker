import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SHARED_PASSWORD = "Respect";
const SUPABASE_URL = "https://uybxzpejfzlvipgtwwio.supabase.co";
const SUPABASE_KEY = "sb_publishable_Bu7XpgEZ6g4DHvXoJxERGg_DBVhzZAd";
const SUPABASE_TABLE = "app_state";
const SUPABASE_ROW_ID = "main";

const state = {
  holidays: [],
  activeHolidayId: ""
};

let saveTimer;
let remoteReady = false;
let ignoreNextSave = false;
let unsubscribeRemote = null;
let supabase = null;

const els = {
  lockScreen: document.querySelector("#lockScreen"),
  appScreen: document.querySelector("#appScreen"),
  passwordForm: document.querySelector("#passwordForm"),
  passwordInput: document.querySelector("#passwordInput"),
  passwordError: document.querySelector("#passwordError"),
  lockButton: document.querySelector("#lockButton"),
  syncStatus: document.querySelector("#syncStatus"),
  holidayForm: document.querySelector("#holidayForm"),
  holidayName: document.querySelector("#holidayName"),
  holidaySelect: document.querySelector("#holidaySelect"),
  holidayWorkspace: document.querySelector("#holidayWorkspace"),
  personForm: document.querySelector("#personForm"),
  personName: document.querySelector("#personName"),
  peopleList: document.querySelector("#peopleList"),
  expenseForm: document.querySelector("#expenseForm"),
  expenseDescription: document.querySelector("#expenseDescription"),
  expenseAmount: document.querySelector("#expenseAmount"),
  expensePayer: document.querySelector("#expensePayer"),
  splitPeople: document.querySelector("#splitPeople"),
  expenseList: document.querySelector("#expenseList"),
  balanceList: document.querySelector("#balanceList"),
  settlementList: document.querySelector("#settlementList")
};

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function money(value) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(value || 0);
}

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#039;");
}

function hasSupabaseConfig() {
  return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

function getActiveHoliday() {
  return state.holidays.find(holiday => holiday.id === state.activeHolidayId) || null;
}

function loadLocal() {
  const saved = localStorage.getItem("shared-expense-data");
  if (!saved) return;

  try {
    const parsed = JSON.parse(saved);
    state.holidays = Array.isArray(parsed.holidays) ? parsed.holidays : [];
    state.activeHolidayId = parsed.activeHolidayId || state.holidays[0]?.id || "";
  } catch {
    state.holidays = [];
    state.activeHolidayId = "";
  }
}

function saveLocal() {
  localStorage.setItem("shared-expense-data", JSON.stringify({
    holidays: state.holidays,
    activeHolidayId: state.activeHolidayId
  }));
}

async function setupRemote() {
  if (!hasSupabaseConfig()) {
    els.syncStatus.textContent = "Using this browser only. Add Supabase config in app.js for shared live data.";
    return;
  }

  supabase ||= createClient(SUPABASE_URL, SUPABASE_KEY);
  els.syncStatus.textContent = "Connecting to shared live data…";

  const { data, error } = await supabase
    .from(SUPABASE_TABLE)
    .select("data")
    .eq("id", SUPABASE_ROW_ID)
    .single();

  if (error) {
    remoteReady = false;
    els.syncStatus.textContent = `Live data error: ${error.message}`;
    return;
  }

  if (data?.data) {
    ignoreNextSave = true;
    state.holidays = Array.isArray(data.data.holidays) ? data.data.holidays : [];
    state.activeHolidayId = data.data.activeHolidayId || state.holidays[0]?.id || "";
    saveLocal();
    render();
  }

  unsubscribeRemote = supabase
    .channel("app-state-changes")
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: SUPABASE_TABLE,
        filter: `id=eq.${SUPABASE_ROW_ID}`
      },
      payload => {
        const nextData = payload.new?.data;
        if (!nextData) return;
        ignoreNextSave = true;
        state.holidays = Array.isArray(nextData.holidays) ? nextData.holidays : [];
        state.activeHolidayId = nextData.activeHolidayId || state.holidays[0]?.id || "";
        saveLocal();
        render();
      }
    )
    .subscribe();

  remoteReady = true;
  els.syncStatus.textContent = "Live shared data is connected.";
}

function queueSave() {
  saveLocal();
  if (ignoreNextSave) {
    ignoreNextSave = false;
    return;
  }

  if (!remoteReady || !hasSupabaseConfig()) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const { error } = await supabase
      .from(SUPABASE_TABLE)
      .update({
        data: {
          holidays: state.holidays,
          activeHolidayId: state.activeHolidayId
        }
      })
      .eq("id", SUPABASE_ROW_ID);

    if (error) els.syncStatus.textContent = `Save error: ${error.message}`;
  }, 250);
}

function showEmpty(container, text) {
  container.innerHTML = `<div class="empty">${text}</div>`;
}

function getExpenseShares(expense) {
  if (expense.shares && typeof expense.shares === "object") {
    return Object.fromEntries(
      Object.entries(expense.shares).map(([personId, amount]) => [personId, roundMoney(amount)])
    );
  }

  if (!expense.splitBetween?.length) return {};
  const share = roundMoney(expense.amount / expense.splitBetween.length);
  return Object.fromEntries(expense.splitBetween.map(personId => [personId, share]));
}

function renderHolidaySelect() {
  if (!state.holidays.length) {
    els.holidaySelect.innerHTML = "<option value=''>No holidays yet</option>";
    els.holidayWorkspace.hidden = true;
    return;
  }

  els.holidaySelect.innerHTML = state.holidays
    .map(holiday => `<option value="${holiday.id}">${escapeHtml(holiday.name)}</option>`)
    .join("");
  els.holidaySelect.value = state.activeHolidayId;
  els.holidayWorkspace.hidden = false;
}

function renderPeople(holiday) {
  if (!holiday.people.length) {
    showEmpty(els.peopleList, "Add the friends attending this holiday.");
    els.expensePayer.innerHTML = "<option value=''>Add people first</option>";
    showEmpty(els.splitPeople, "Add people before splitting an expense.");
    return;
  }

  els.peopleList.innerHTML = holiday.people.map(person => `
    <div class="pill">
      <strong>${escapeHtml(person.name)}</strong>
      <button class="danger" data-remove-person="${person.id}">Remove</button>
    </div>
  `).join("");

  els.expensePayer.innerHTML = holiday.people
    .map(person => `<option value="${person.id}">${escapeHtml(person.name)}</option>`)
    .join("");

  els.splitPeople.innerHTML = holiday.people.map(person => `
    <div class="split-row">
      <label class="checkbox-row">
        <input type="checkbox" name="splitPerson" value="${person.id}" checked>
        ${escapeHtml(person.name)}
      </label>
      <input class="split-amount" type="number" min="0" step="0.01" placeholder="Equal" data-split-amount="${person.id}">
    </div>
  `).join("");
}

function renderExpenses(holiday) {
  if (!holiday.expenses.length) {
    showEmpty(els.expenseList, "No expenses yet.");
    return;
  }

  els.expenseList.innerHTML = holiday.expenses.slice().reverse().map(expense => {
    const payer = holiday.people.find(person => person.id === expense.payerId)?.name || "Unknown";
    const shares = getExpenseShares(expense);
    const splitNames = Object.entries(shares)
      .map(([id, share]) => {
        const name = holiday.people.find(person => person.id === id)?.name;
        return name ? `${name} ${money(share)}` : "";
      })
      .filter(Boolean)
      .join(", ");

    return `
      <div class="row">
        <div>
          <strong>${escapeHtml(expense.description)}</strong>
          <div class="expense-meta">${money(expense.amount)} paid by ${escapeHtml(payer)}</div>
          <div class="expense-meta">Split: ${escapeHtml(splitNames || "Nobody")}</div>
        </div>
        <button class="danger" data-remove-expense="${expense.id}">Delete</button>
      </div>
    `;
  }).join("");
}

function calculateBalances(holiday) {
  const balances = Object.fromEntries(holiday.people.map(person => [person.id, 0]));

  holiday.expenses.forEach(expense => {
    const shares = getExpenseShares(expense);
    if (!Object.keys(shares).length) return;
    balances[expense.payerId] = (balances[expense.payerId] || 0) + expense.amount;
    Object.entries(shares).forEach(([personId, share]) => {
      balances[personId] = (balances[personId] || 0) - share;
    });
  });

  return balances;
}

function calculateSettlements(holiday, balances) {
  const debtors = [];
  const creditors = [];

  holiday.people.forEach(person => {
    const amount = Math.round((balances[person.id] || 0) * 100) / 100;
    if (amount < -0.009) debtors.push({ person, amount: -amount });
    if (amount > 0.009) creditors.push({ person, amount });
  });

  const settlements = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const amount = Math.min(debtors[i].amount, creditors[j].amount);
    settlements.push({ from: debtors[i].person.name, to: creditors[j].person.name, amount });
    debtors[i].amount = Math.round((debtors[i].amount - amount) * 100) / 100;
    creditors[j].amount = Math.round((creditors[j].amount - amount) * 100) / 100;
    if (debtors[i].amount <= 0.009) i += 1;
    if (creditors[j].amount <= 0.009) j += 1;
  }

  return settlements;
}

function renderBalances(holiday) {
  if (!holiday.people.length) {
    showEmpty(els.balanceList, "Balances appear once people are added.");
    showEmpty(els.settlementList, "No repayments yet.");
    return;
  }

  const balances = calculateBalances(holiday);
  els.balanceList.innerHTML = holiday.people.map(person => {
    const amount = Math.round((balances[person.id] || 0) * 100) / 100;
    const className = amount >= 0 ? "money-positive" : "money-negative";
    const label = amount >= 0 ? "is owed" : "owes";
    return `<div class="row"><strong>${escapeHtml(person.name)}</strong><span class="${className}">${label} ${money(Math.abs(amount))}</span></div>`;
  }).join("");

  const settlements = calculateSettlements(holiday, balances);
  if (!settlements.length) {
    showEmpty(els.settlementList, "Everyone is settled up.");
    return;
  }

  els.settlementList.innerHTML = settlements
    .map(item => `<div class="row"><span>${escapeHtml(item.from)} pays ${escapeHtml(item.to)}</span><strong>${money(item.amount)}</strong></div>`)
    .join("");
}

function render() {
  renderHolidaySelect();
  const holiday = getActiveHoliday();
  if (!holiday) return;

  holiday.people ||= [];
  holiday.expenses ||= [];
  renderPeople(holiday);
  renderExpenses(holiday);
  renderBalances(holiday);
}

function unlock() {
  sessionStorage.setItem("shared-expense-unlocked", "true");
  els.lockScreen.hidden = true;
  els.appScreen.hidden = false;
  if (hasSupabaseConfig() && !unsubscribeRemote) setupRemote();
  render();
}

els.passwordForm.addEventListener("submit", event => {
  event.preventDefault();
  if (els.passwordInput.value === SHARED_PASSWORD) {
    els.passwordError.hidden = true;
    unlock();
  } else {
    els.passwordError.hidden = false;
  }
});

els.lockButton.addEventListener("click", () => {
  sessionStorage.removeItem("shared-expense-unlocked");
  if (supabase && unsubscribeRemote) {
    supabase.removeChannel(unsubscribeRemote);
    unsubscribeRemote = null;
    remoteReady = false;
  }
  els.lockScreen.hidden = false;
  els.appScreen.hidden = true;
});

els.holidayForm.addEventListener("submit", event => {
  event.preventDefault();
  const name = els.holidayName.value.trim();
  if (!name) return;
  const holiday = { id: uid(), name, people: [], expenses: [] };
  state.holidays.push(holiday);
  state.activeHolidayId = holiday.id;
  els.holidayName.value = "";
  queueSave();
  render();
});

els.holidaySelect.addEventListener("change", () => {
  state.activeHolidayId = els.holidaySelect.value;
  queueSave();
  render();
});

els.personForm.addEventListener("submit", event => {
  event.preventDefault();
  const holiday = getActiveHoliday();
  const name = els.personName.value.trim();
  if (!holiday || !name) return;
  holiday.people.push({ id: uid(), name });
  els.personName.value = "";
  queueSave();
  render();
});

els.peopleList.addEventListener("click", event => {
  const id = event.target.dataset.removePerson;
  const holiday = getActiveHoliday();
  if (!id || !holiday) return;
  holiday.people = holiday.people.filter(person => person.id !== id);
  holiday.expenses = holiday.expenses.filter(expense => {
    const shares = getExpenseShares(expense);
    return expense.payerId !== id && !Object.keys(shares).includes(id);
  });
  queueSave();
  render();
});

els.expenseForm.addEventListener("submit", event => {
  event.preventDefault();
  const holiday = getActiveHoliday();
  if (!holiday) return;

  const splitBetween = [...document.querySelectorAll("input[name='splitPerson']:checked")].map(input => input.value);
  if (!splitBetween.length) return;

  const amount = roundMoney(els.expenseAmount.value);
  const enteredShares = Object.fromEntries(splitBetween.map(personId => {
    const input = document.querySelector(`[data-split-amount="${personId}"]`);
    return [personId, roundMoney(input?.value)];
  }).filter(([, share]) => share > 0));
  const hasCustomShares = Object.keys(enteredShares).length > 0;
  let shares = null;

  if (hasCustomShares) {
    const totalShares = roundMoney(Object.values(enteredShares).reduce((sum, share) => sum + share, 0));
    if (totalShares !== amount || Object.keys(enteredShares).length !== splitBetween.length) {
      alert("Custom split amounts must be entered for every selected person and add up to the total expense.");
      return;
    }
    shares = enteredShares;
  }

  holiday.expenses.push({
    id: uid(),
    description: els.expenseDescription.value.trim(),
    amount,
    payerId: els.expensePayer.value,
    splitBetween,
    shares,
    createdAt: new Date().toISOString()
  });

  els.expenseDescription.value = "";
  els.expenseAmount.value = "";
  document.querySelectorAll("[data-split-amount]").forEach(input => {
    input.value = "";
  });
  queueSave();
  render();
});

els.expenseList.addEventListener("click", event => {
  const id = event.target.dataset.removeExpense;
  const holiday = getActiveHoliday();
  if (!id || !holiday) return;
  holiday.expenses = holiday.expenses.filter(expense => expense.id !== id);
  queueSave();
  render();
});

loadLocal();
if (sessionStorage.getItem("shared-expense-unlocked") === "true") unlock();
if (els.appScreen.hidden && !hasSupabaseConfig()) setupRemote();
render();
