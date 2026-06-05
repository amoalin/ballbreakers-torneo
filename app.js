const STORAGE_KEY = "ballbreakers-tournament-v2";

const state = normalizeState(loadState());
const cloud = {
  enabled: false,
  ready: false,
  applyingRemote: false,
  saveTimer: null,
  docRef: null,
  setDoc: null,
  serverTimestamp: null,
};

const els = {
  teamForm: document.querySelector("#teamForm"),
  teamName: document.querySelector("#teamName"),
  teamNote: document.querySelector("#teamNote"),
  groupCount: document.querySelector("#groupCount"),
  drawBtn: document.querySelector("#drawBtn"),
  scheduleBtn: document.querySelector("#scheduleBtn"),
  resetBtn: document.querySelector("#resetBtn"),
  printBtn: document.querySelector("#printBtn"),
  syncStatus: document.querySelector("#syncStatus"),
  teamList: document.querySelector("#teamList"),
  teamCount: document.querySelector("#teamCount"),
  groupsGrid: document.querySelector("#groupsGrid"),
  drawStatus: document.querySelector("#drawStatus"),
  matchList: document.querySelector("#matchList"),
  standingsGrid: document.querySelector("#standingsGrid"),
  finalsList: document.querySelector("#finalsList"),
  finalsStatus: document.querySelector("#finalsStatus"),
  setRowTemplate: document.querySelector("#setRowTemplate"),
  tabs: document.querySelectorAll(".tab"),
  views: {
    groups: document.querySelector("#groupsView"),
    matches: document.querySelector("#matchesView"),
    standings: document.querySelector("#standingsView"),
    finals: document.querySelector("#finalsView"),
  },
};

els.groupCount.value = state.settings.groupCount;
render();
initCloudSync();

els.teamForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = els.teamName.value.trim();
  const note = els.teamNote.value.trim();

  if (!name) return;
  if (state.teams.some((team) => team.name.toLowerCase() === name.toLowerCase())) {
    alert("Ese equipo ya esta registrado.");
    return;
  }

  state.teams.push({ id: crypto.randomUUID(), name, note });
  els.teamForm.reset();
  saveAndRender();
});

els.groupCount.addEventListener("change", () => {
  state.settings.groupCount = clamp(Number(els.groupCount.value), 1, 8);
  els.groupCount.value = state.settings.groupCount;
  state.finals = createFinalState();
  saveAndRender();
});

els.drawBtn.addEventListener("click", () => {
  if (state.teams.length < 2) {
    alert("Agrega al menos 2 equipos para hacer el sorteo.");
    return;
  }

  const groupCount = Math.min(state.settings.groupCount, state.teams.length);
  const groups = Array.from({ length: groupCount }, (_, index) => ({
    id: `group-${index + 1}`,
    name: `Grupo ${String.fromCharCode(65 + index)}`,
    teamIds: [],
  }));

  shuffle([...state.teams]).forEach((team, index) => {
    groups[index % groupCount].teamIds.push(team.id);
  });

  state.groups = groups;
  state.matches = [];
  state.finals = createFinalState();
  saveAndRender();
  showTab("groups");
});

els.scheduleBtn.addEventListener("click", () => {
  if (!state.groups.length) {
    alert("Primero sortea los grupos.");
    return;
  }

  state.matches = state.groups.flatMap((group) => {
    const matches = [];
    group.teamIds.forEach((homeId, homeIndex) => {
      group.teamIds.slice(homeIndex + 1).forEach((awayId) => {
        matches.push(createMatch({ stage: "group", groupId: group.id, homeId, awayId }));
      });
    });
    return matches;
  });
  state.finals = createFinalState();

  saveAndRender();
  showTab("matches");
});

els.resetBtn.addEventListener("click", () => {
  const confirmed = confirm("Esto borrara equipos, grupos, partidos y marcadores guardados. Deseas reiniciar?");
  if (!confirmed) return;
  Object.assign(state, createInitialState());
  els.groupCount.value = state.settings.groupCount;
  saveAndRender();
});

els.printBtn.addEventListener("click", () => window.print());

els.tabs.forEach((tab) => {
  tab.addEventListener("click", () => showTab(tab.dataset.tab));
});

function createInitialState() {
  return {
    teams: [],
    groups: [],
    matches: [],
    finals: createFinalState(),
    settings: {
      groupCount: 2,
    },
  };
}

function createFinalState() {
  return {
    bracketKey: "",
    matches: [],
  };
}

function createMatch({ stage, groupId = "", round = "", label = "", homeId = "", awayId = "", slot = "" }) {
  return {
    id: crypto.randomUUID(),
    stage,
    groupId,
    round,
    label,
    slot,
    homeId,
    awayId,
    sets: [{ home: null, away: null }],
  };
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem("ballbreakers-tournament-v1"));
    return saved ? { ...createInitialState(), ...saved } : createInitialState();
  } catch {
    return createInitialState();
  }
}

function normalizeState(rawState) {
  const nextState = { ...createInitialState(), ...rawState };
  nextState.settings = { groupCount: 2, ...nextState.settings };
  delete nextState.settings.setsToWin;
  nextState.matches = (nextState.matches || []).map(normalizeMatch);
  nextState.finals = nextState.finals || createFinalState();
  nextState.finals.matches = (nextState.finals.matches || []).map(normalizeMatch);
  return nextState;
}

function normalizeMatch(match) {
  const firstSet = match.sets?.[0] || { home: null, away: null };
  return {
    ...match,
    stage: match.stage || "group",
    round: match.round || "",
    label: match.label || "",
    slot: match.slot || "",
    sets: [{ home: firstSet.home ?? null, away: firstSet.away ?? null }],
  };
}

function saveAndRender() {
  syncFinals();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  render();
  queueCloudSave();
}

function render() {
  syncFinals();
  renderTeams();
  renderGroups();
  renderMatches();
  renderStandings();
  renderFinals();
  updateButtons();
}

function renderTeams() {
  els.teamCount.textContent = state.teams.length;
  els.teamList.innerHTML = "";

  state.teams.forEach((team) => {
    const item = document.createElement("li");
    item.className = "team-item";
    item.innerHTML = `
      <div>
        <strong>${escapeHtml(team.name)}</strong>
        ${team.note ? `<small>${escapeHtml(team.note)}</small>` : ""}
      </div>
      <button class="small-icon" type="button" title="Quitar equipo" aria-label="Quitar ${escapeHtml(team.name)}">x</button>
    `;
    item.querySelector("button").addEventListener("click", () => removeTeam(team.id));
    els.teamList.append(item);
  });
}

function removeTeam(teamId) {
  state.teams = state.teams.filter((team) => team.id !== teamId);
  state.groups = state.groups
    .map((group) => ({ ...group, teamIds: group.teamIds.filter((id) => id !== teamId) }))
    .filter((group) => group.teamIds.length);
  state.matches = state.matches.filter((match) => match.homeId !== teamId && match.awayId !== teamId);
  state.finals = createFinalState();
  saveAndRender();
}

function renderGroups() {
  els.groupsGrid.innerHTML = "";
  els.drawStatus.textContent = state.groups.length
    ? `${state.groups.length} grupo${state.groups.length === 1 ? "" : "s"} sorteado${state.groups.length === 1 ? "" : "s"}.`
    : "Agrega equipos y presiona sortear.";

  state.groups.forEach((group) => {
    const card = document.createElement("article");
    card.className = "group-card";
    const teams = group.teamIds.map(getTeam).filter(Boolean);
    card.innerHTML = `
      <h3>${escapeHtml(group.name)}</h3>
      <ol>
        ${teams.map((team) => `<li>${escapeHtml(team.name)}</li>`).join("")}
      </ol>
    `;
    els.groupsGrid.append(card);
  });
}

function renderMatches() {
  els.matchList.innerHTML = "";
  state.matches.forEach((match, index) => {
    const group = state.groups.find((item) => item.id === match.groupId);
    els.matchList.append(createMatchCard(match, group?.name || "Grupo", `Partido ${index + 1}`));
  });
}

function renderFinals() {
  els.finalsList.innerHTML = "";
  els.finalsStatus.textContent = getFinalsStatus();

  state.finals.matches.forEach((match) => {
    els.finalsList.append(createMatchCard(match, match.round, match.label));
  });
}

function createMatchCard(match, badge, label) {
  const home = getTeam(match.homeId);
  const away = getTeam(match.awayId);
  const result = getMatchResult(match);
  const card = document.createElement("article");
  card.className = "match-card";
  card.innerHTML = `
    <div class="match-meta">
      <span>${escapeHtml(badge)} - ${escapeHtml(label)}</span>
      <div class="match-teams">
        <div class="${result.winnerId === match.homeId ? "winner" : ""}">${escapeHtml(home?.name || "Por definir")}</div>
        <div class="${result.winnerId === match.awayId ? "winner" : ""}">${escapeHtml(away?.name || "Por definir")}</div>
      </div>
      <small>${result.summary}</small>
    </div>
    <div class="score-panel"></div>
  `;

  const scorePanel = card.querySelector(".score-panel");
  match.sets.forEach((set, setIndex) => {
    const row = els.setRowTemplate.content.firstElementChild.cloneNode(true);
    const homeInput = row.querySelector(".home-score");
    const awayInput = row.querySelector(".away-score");
    homeInput.value = set.home ?? "";
    awayInput.value = set.away ?? "";
    homeInput.disabled = !match.homeId || !match.awayId;
    awayInput.disabled = !match.homeId || !match.awayId;
    homeInput.addEventListener("input", () => updateSet(match.id, setIndex, "home", homeInput.value, false));
    awayInput.addEventListener("input", () => updateSet(match.id, setIndex, "away", awayInput.value, false));
    homeInput.addEventListener("change", () => updateSet(match.id, setIndex, "home", homeInput.value, true));
    awayInput.addEventListener("change", () => updateSet(match.id, setIndex, "away", awayInput.value, true));
    homeInput.addEventListener("keydown", (event) => commitScoreOnEnter(event, match.id, setIndex, "home", homeInput));
    awayInput.addEventListener("keydown", (event) => commitScoreOnEnter(event, match.id, setIndex, "away", awayInput));
    scorePanel.append(row);
  });

  return card;
}

function renderStandings() {
  els.standingsGrid.innerHTML = "";

  state.groups.forEach((group) => {
    const rows = calculateStandings(group);
    const card = document.createElement("article");
    card.className = "standing-card";
    card.innerHTML = `
      <h3>${escapeHtml(group.name)}</h3>
      <table class="standings-table">
        <thead>
          <tr>
            <th>Equipo</th>
            <th>PJ</th>
            <th>PG</th>
            <th>PP</th>
            <th>PF</th>
            <th>PC</th>
            <th>Dif</th>
            <th>Pts</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (row) => `
                <tr>
                  <td>${escapeHtml(row.name)}</td>
                  <td>${row.played}</td>
                  <td>${row.won}</td>
                  <td>${row.lost}</td>
                  <td>${row.pointsFor}</td>
                  <td>${row.pointsAgainst}</td>
                  <td>${row.pointsFor - row.pointsAgainst}</td>
                  <td><strong>${row.tablePoints}</strong></td>
                </tr>
              `,
            )
            .join("")}
        </tbody>
      </table>
    `;
    els.standingsGrid.append(card);
  });
}

function calculateStandings(group) {
  const rows = group.teamIds.map((teamId) => {
    const team = getTeam(teamId);
    return {
      id: teamId,
      name: team?.name ?? "Equipo",
      played: 0,
      won: 0,
      lost: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      tablePoints: 0,
    };
  });

  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));

  state.matches
    .filter((match) => match.groupId === group.id)
    .forEach((match) => {
      const result = getMatchResult(match);
      if (!result.complete || !byId[match.homeId] || !byId[match.awayId]) return;

      const home = byId[match.homeId];
      const away = byId[match.awayId];
      home.played += 1;
      away.played += 1;
      home.pointsFor += result.homePoints;
      home.pointsAgainst += result.awayPoints;
      away.pointsFor += result.awayPoints;
      away.pointsAgainst += result.homePoints;

      if (result.winnerId === match.homeId) {
        home.won += 1;
        home.tablePoints += 3;
        away.lost += 1;
      } else {
        away.won += 1;
        away.tablePoints += 3;
        home.lost += 1;
      }
    });

  return rows.sort((a, b) => {
    const pointDiffA = a.pointsFor - a.pointsAgainst;
    const pointDiffB = b.pointsFor - b.pointsAgainst;
    return (
      b.tablePoints - a.tablePoints ||
      b.won - a.won ||
      pointDiffB - pointDiffA ||
      b.pointsFor - a.pointsFor ||
      a.name.localeCompare(b.name)
    );
  });
}

function syncFinals() {
  if (!state.finals) state.finals = createFinalState();

  if (!isFinalBracketReady()) {
    if (!state.finals.matches.some((match) => getMatchResult(match).complete)) {
      state.finals = createFinalState();
    }
    return;
  }

  const groupA = state.groups[0];
  const groupB = state.groups[1];
  const topA = calculateStandings(groupA).slice(0, 4);
  const topB = calculateStandings(groupB).slice(0, 4);
  const bracketKey = [...topA, ...topB].map((row) => row.id).join("|");

  if (state.finals.bracketKey !== bracketKey) {
    state.finals = {
      bracketKey,
      matches: createQuarterFinals(topA, topB),
    };
  }

  advanceFinals();
}

function isFinalBracketReady() {
  if (state.groups.length !== 2) return false;
  if (state.groups.some((group) => group.teamIds.length < 4)) return false;
  if (!state.matches.length) return false;
  return state.matches.every((match) => getMatchResult(match).complete);
}

function createQuarterFinals(topA, topB) {
  return [
    createMatch({ stage: "final", round: "Cuartos", label: "1A vs 4B", slot: "q1", homeId: topA[0].id, awayId: topB[3].id }),
    createMatch({ stage: "final", round: "Cuartos", label: "1B vs 4A", slot: "q2", homeId: topB[0].id, awayId: topA[3].id }),
    createMatch({ stage: "final", round: "Cuartos", label: "2A vs 3B", slot: "q3", homeId: topA[1].id, awayId: topB[2].id }),
    createMatch({ stage: "final", round: "Cuartos", label: "2B vs 3A", slot: "q4", homeId: topB[1].id, awayId: topA[2].id }),
  ];
}

function advanceFinals() {
  const q1 = findFinalMatch("q1");
  const q2 = findFinalMatch("q2");
  const q3 = findFinalMatch("q3");
  const q4 = findFinalMatch("q4");
  const s1Home = getWinner(q1);
  const s1Away = getWinner(q4);
  const s2Home = getWinner(q2);
  const s2Away = getWinner(q3);

  upsertFinalMatch("s1", "Semifinales", "Ganador 1A/4B vs Ganador 2B/3A", s1Home, s1Away);
  upsertFinalMatch("s2", "Semifinales", "Ganador 1B/4A vs Ganador 2A/3B", s2Home, s2Away);

  const s1 = findFinalMatch("s1");
  const s2 = findFinalMatch("s2");
  upsertFinalMatch("f1", "Final", "Ganadores semifinales", getWinner(s1), getWinner(s2));
}

function upsertFinalMatch(slot, round, label, homeId, awayId) {
  const existing = findFinalMatch(slot);
  if (!homeId || !awayId) {
    if (existing) {
      existing.homeId = "";
      existing.awayId = "";
      existing.sets = [{ home: null, away: null }];
    }
    return;
  }

  if (!existing) {
    state.finals.matches.push(createMatch({ stage: "final", round, label, slot, homeId, awayId }));
    return;
  }

  if (existing.homeId !== homeId || existing.awayId !== awayId) {
    existing.homeId = homeId;
    existing.awayId = awayId;
    existing.sets = [{ home: null, away: null }];
  }
}

function findFinalMatch(slot) {
  return state.finals.matches.find((match) => match.slot === slot);
}

function getWinner(match) {
  if (!match) return "";
  return getMatchResult(match).winnerId || "";
}

function getFinalsStatus() {
  if (state.groups.length !== 2) return "La fase final esta pensada para 2 grupos: A y B.";
  if (state.groups.some((group) => group.teamIds.length < 4)) return "Necesitas al menos 4 equipos en cada grupo para clasificar a cuartos.";
  if (!state.matches.length) return "Crea los partidos de grupos para comenzar.";
  if (!state.matches.every((match) => getMatchResult(match).complete)) return "Se genera al completar todos los partidos de grupos.";

  const champion = getWinner(findFinalMatch("f1"));
  return champion ? `Campeon: ${getTeam(champion)?.name || "Equipo"}` : "Cuartos generados automaticamente.";
}

function commitScoreOnEnter(event, matchId, setIndex, side, input) {
  if (event.key !== "Enter") return;
  updateSet(matchId, setIndex, side, input.value, true);
  input.blur();
}

function updateSet(matchId, setIndex, side, value, shouldRender = true) {
  const match = [...state.matches, ...state.finals.matches].find((item) => item.id === matchId);
  if (!match) return;
  const numericValue = value === "" ? null : clamp(Number(value), 0, 99);
  match.sets[setIndex][side] = Number.isNaN(numericValue) ? null : numericValue;
  if (shouldRender) {
    saveAndRender();
  } else {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    queueCloudSave();
  }
}

async function initCloudSync() {
  const config = window.BALLBREAKERS_FIREBASE_CONFIG;
  const tournamentId = window.BALLBREAKERS_TOURNAMENT_ID || "torneo-ballbreakers";

  if (!config?.apiKey || !config?.projectId) {
    setSyncStatus("Modo local");
    return;
  }

  try {
    setSyncStatus("Conectando...");
    const appModule = await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js");
    const firestoreModule = await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js");
    const app = appModule.initializeApp(config);
    const db = firestoreModule.getFirestore(app);

    cloud.enabled = true;
    cloud.ready = true;
    cloud.docRef = firestoreModule.doc(db, "tournaments", tournamentId);
    cloud.setDoc = firestoreModule.setDoc;
    cloud.serverTimestamp = firestoreModule.serverTimestamp;

    firestoreModule.onSnapshot(
      cloud.docRef,
      (snapshot) => {
        cloud.ready = true;
        setSyncStatus("Sincronizado");

        if (!snapshot.exists()) {
          queueCloudSave();
          return;
        }

        const remoteState = snapshot.data()?.state;
        if (!remoteState) return;

        cloud.applyingRemote = true;
        replaceState(normalizeState(remoteState));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        render();
        cloud.applyingRemote = false;
      },
      () => {
        cloud.ready = false;
        setSyncStatus("Sin conexion");
      },
    );
  } catch {
    cloud.ready = false;
    setSyncStatus("Modo local");
  }
}

function queueCloudSave() {
  if (!cloud.enabled || !cloud.ready || cloud.applyingRemote) return;
  clearTimeout(cloud.saveTimer);
  cloud.saveTimer = setTimeout(saveToCloud, 450);
}

async function saveToCloud() {
  if (!cloud.docRef || !cloud.setDoc) return;

  try {
    setSyncStatus("Guardando...");
    await cloud.setDoc(
      cloud.docRef,
      {
        state: cleanStateForCloud(state),
        updatedAt: cloud.serverTimestamp(),
      },
      { merge: true },
    );
    setSyncStatus("Sincronizado");
  } catch {
    setSyncStatus("Sin conexion");
  }
}

function replaceState(nextState) {
  Object.keys(state).forEach((key) => delete state[key]);
  Object.assign(state, nextState);
}

function cleanStateForCloud(source) {
  return JSON.parse(JSON.stringify(source));
}

function setSyncStatus(message) {
  if (!els.syncStatus) return;
  els.syncStatus.textContent = message;
  els.syncStatus.dataset.status = message.toLowerCase().replaceAll(" ", "-");
}

function getMatchResult(match) {
  const set = match.sets?.[0] || { home: null, away: null };
  const home = toScore(set.home);
  const away = toScore(set.away);
  const complete = home !== null && away !== null && home !== away;
  const winnerId = complete ? (home > away ? match.homeId : match.awayId) : null;
  const homePoints = home ?? 0;
  const awayPoints = away ?? 0;
  const summary = complete
    ? `Final: ${homePoints}-${awayPoints}`
    : home !== null && away !== null && home === away
      ? "Debe haber un ganador"
      : "Marcador pendiente";

  return { complete, winnerId, homePoints, awayPoints, summary };
}

function updateButtons() {
  els.drawBtn.disabled = state.teams.length < 2;
  els.scheduleBtn.disabled = !state.groups.length;
}

function showTab(name) {
  els.tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.tab === name));
  Object.entries(els.views).forEach(([viewName, view]) => {
    view.classList.toggle("active-view", viewName === name);
  });
}

function getTeam(teamId) {
  return state.teams.find((team) => team.id === teamId);
}

function shuffle(items) {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [items[index], items[randomIndex]] = [items[randomIndex], items[index]];
  }
  return items;
}

function toScore(value) {
  return value === null || value === "" || Number.isNaN(Number(value)) ? null : Number(value);
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
