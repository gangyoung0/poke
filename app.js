const DEFAULT_MAX_POKEMON_ID = 1025;
const POKEAPI_BASE = "https://pokeapi.co/api/v2";
const AUTO_NEXT_DELAY_MS = 1200;
const QUIZ_TIME_LIMIT_SEC = 5;

const GENERATION_RANGES = {
  1: [1, 151],
  2: [152, 251],
  3: [252, 386],
  4: [387, 493],
  5: [494, 649],
  6: [650, 721],
  7: [722, 809],
  8: [810, 905],
  9: [906, 1025],
};

const TYPE_META = {
  normal: { label: "노말", color: "#9aa1ac" },
  fire: { label: "불꽃", color: "#e56a34" },
  water: { label: "물", color: "#4f88e8" },
  electric: { label: "전기", color: "#d6b529" },
  grass: { label: "풀", color: "#5fae54" },
  ice: { label: "얼음", color: "#65c3d8" },
  fighting: { label: "격투", color: "#b65f4f" },
  poison: { label: "독", color: "#8c58b9" },
  ground: { label: "땅", color: "#c59a54" },
  flying: { label: "비행", color: "#7a9ce6" },
  psychic: { label: "에스퍼", color: "#d56287" },
  bug: { label: "벌레", color: "#83a23e" },
  rock: { label: "바위", color: "#9f8152" },
  ghost: { label: "고스트", color: "#6b67b3" },
  dragon: { label: "드래곤", color: "#5a66c9" },
  dark: { label: "악", color: "#5f5450" },
  steel: { label: "강철", color: "#6f8a9a" },
  fairy: { label: "페어리", color: "#cc6ec1" },
};

const setupScreenEl = document.getElementById("setup-screen");
const quizScreenEl = document.getElementById("quiz-screen");
const generationCheckboxEls = Array.from(document.querySelectorAll('input[name="generation"]'));
const quizCountInputEl = document.getElementById("quiz-count-input");
const easyModeInputEl = document.getElementById("easy-mode-input");
const blackoutModeInputEl = document.getElementById("blackout-mode-input");
const setupErrorEl = document.getElementById("setup-error");
const startBtn = document.getElementById("start-btn");

const imageEl = document.getElementById("pokemon-image");
const choicesEl = document.getElementById("choices");
const messageEl = document.getElementById("result-message");
const scoreEl = document.getElementById("score");
const roundEl = document.getElementById("round");
const totalEl = document.getElementById("total");
const timerBarEl = document.getElementById("timer-bar");
const nextBtn = document.getElementById("next-btn");
const pauseBtn = document.getElementById("pause-btn");
const homeBtn = document.getElementById("home-btn");
const restartBtn = document.getElementById("restart-btn");
const pauseOverlayEl = document.getElementById("pause-overlay");

const modalEl = document.getElementById("result-modal");
const modalScoreEl = document.getElementById("modal-score");
const modalCommentEl = document.getElementById("modal-comment");
const modalRestartBtn = document.getElementById("modal-restart-btn");
const modalSettingsBtn = document.getElementById("modal-settings-btn");

let score = 0;
let round = 0;
let totalRounds = 10;
let currentAnswer = null;
let answered = false;
let maxPokemonId = DEFAULT_MAX_POKEMON_ID;
let selectableIds = [];
let useEasyMode = false;
let useBlackoutMode = true;

let isLoadingRound = false;
let isPaused = false;
let pauseMessageBackup = "";
let wasNextEnabledBeforePause = false;

let questionTimer = null;
let questionDeadline = 0;
let remainingQuestionMs = QUIZ_TIME_LIMIT_SEC * 1000;

let autoNextTimer = null;
let autoNextTarget = null;
let autoNextStartedAt = 0;
let remainingAutoNextMs = 0;

let nextQuestionPromise = null;

function applyTheme() {
  document.body.dataset.theme = "dot";
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function setTimerProgress(percent) {
  timerBarEl.style.width = `${Math.max(0, Math.min(100, percent))}%`;
}

function maskPokemonImage() {
  if (useBlackoutMode) imageEl.classList.add("blackout");
  else imageEl.classList.remove("blackout");
}

function revealPokemonImage() {
  imageEl.classList.remove("blackout");
}

function setChoiceButtonsDisabled(disabled) {
  Array.from(document.querySelectorAll(".choice-btn")).forEach((btn) => {
    btn.disabled = disabled;
  });
}

function clearQuestionTimer() {
  if (questionTimer) {
    clearInterval(questionTimer);
    questionTimer = null;
  }
}

function startQuestionTimer(durationMs = QUIZ_TIME_LIMIT_SEC * 1000) {
  clearQuestionTimer();
  remainingQuestionMs = durationMs;
  questionDeadline = Date.now() + durationMs;

  questionTimer = setInterval(() => {
    if (answered || isPaused) return;

    remainingQuestionMs = Math.max(0, questionDeadline - Date.now());
    setTimerProgress((remainingQuestionMs / (QUIZ_TIME_LIMIT_SEC * 1000)) * 100);

    if (remainingQuestionMs <= 0) {
      clearQuestionTimer();
      setTimerProgress(0);
      handleTimeOut();
    }
  }, 100);
}

function pauseQuestionTimer() {
  if (!questionTimer) return;
  remainingQuestionMs = Math.max(0, questionDeadline - Date.now());
  clearQuestionTimer();
}

function resumeQuestionTimer() {
  if (answered || isLoadingRound || remainingQuestionMs <= 0) return;
  startQuestionTimer(remainingQuestionMs);
}

function clearAutoNextTimer() {
  if (autoNextTimer) {
    clearTimeout(autoNextTimer);
    autoNextTimer = null;
  }
}

function scheduleAutoNext(targetFn, delayMs) {
  clearAutoNextTimer();
  autoNextTarget = targetFn;
  remainingAutoNextMs = delayMs;
  autoNextStartedAt = Date.now();

  autoNextTimer = setTimeout(() => {
    clearAutoNextTimer();
    remainingAutoNextMs = 0;
    const fn = autoNextTarget;
    autoNextTarget = null;
    if (typeof fn === "function") fn();
  }, delayMs);
}

function pauseAutoNext() {
  if (!autoNextTimer) return;
  remainingAutoNextMs = Math.max(0, remainingAutoNextMs - (Date.now() - autoNextStartedAt));
  clearAutoNextTimer();
}

function resumeAutoNext() {
  if (!autoNextTarget || remainingAutoNextMs <= 0) return;
  scheduleAutoNext(autoNextTarget, remainingAutoNextMs);
}

function preloadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("이미지 프리로드 실패"));
    img.src = src;
  });
}

function getResultComment(value, total) {
  const ratio = value / total;
  if (ratio === 1) return "완벽해요! 포켓몬 마스터 인정";
  if (ratio >= 0.8) return "아주 잘했어요! 거의 마스터 수준";
  if (ratio >= 0.6) return "좋아요! 감이 꽤 좋네요";
  if (ratio >= 0.4) return "나쁘지 않아요. 한 번 더 도전해봐요";
  return "다시 도전하면 금방 늘어요";
}

function openResultModal() {
  modalScoreEl.textContent = `${score} / ${totalRounds} 점`;
  modalCommentEl.textContent = getResultComment(score, totalRounds);
  modalEl.hidden = false;
}

function closeResultModal() {
  modalEl.hidden = true;
}

function showSetupScreen() {
  closeResultModal();
  setupScreenEl.hidden = false;
  quizScreenEl.hidden = true;
}

function showQuizScreen() {
  setupScreenEl.hidden = true;
  quizScreenEl.hidden = false;
}

function getSelectedGenerations() {
  return generationCheckboxEls
    .filter((checkbox) => checkbox.checked)
    .map((checkbox) => Number(checkbox.value))
    .sort((a, b) => a - b);
}

function buildSelectableIds(generations) {
  const ids = [];
  generations.forEach((generation) => {
    const [start, end] = GENERATION_RANGES[generation];
    const cappedEnd = Math.min(end, maxPokemonId);
    for (let id = start; id <= cappedEnd; id += 1) {
      ids.push(id);
    }
  });
  return ids;
}

function validateSetup() {
  const generations = getSelectedGenerations();
  if (generations.length === 0) {
    return { ok: false, message: "최소 1개 세대를 선택해주세요." };
  }

  const quizCount = Number(quizCountInputEl.value);
  if (!Number.isInteger(quizCount) || quizCount < 1 || quizCount > 100) {
    return { ok: false, message: "퀴즈 수는 1~100 사이로 입력해주세요." };
  }

  const ids = buildSelectableIds(generations);
  if (ids.length < 4) {
    return { ok: false, message: "선택한 세대에서 문제를 만들 수 없습니다." };
  }

  return {
    ok: true,
    quizCount,
    ids,
    easyMode: easyModeInputEl.checked,
    blackoutMode: blackoutModeInputEl.checked,
  };
}

async function fetchSpeciesCount() {
  const response = await fetch(`${POKEAPI_BASE}/pokemon-species?limit=1`);
  if (!response.ok) return DEFAULT_MAX_POKEMON_ID;

  const data = await response.json();
  return Number.isInteger(data.count) ? data.count : DEFAULT_MAX_POKEMON_ID;
}

async function fetchPokemon(id) {
  const [pokemonRes, speciesRes] = await Promise.all([
    fetch(`${POKEAPI_BASE}/pokemon/${id}`),
    fetch(`${POKEAPI_BASE}/pokemon-species/${id}`),
  ]);

  if (!pokemonRes.ok || !speciesRes.ok) {
    throw new Error("포켓몬 정보를 불러오지 못했습니다.");
  }

  const [pokemonData, speciesData] = await Promise.all([pokemonRes.json(), speciesRes.json()]);
  const koreanName =
    speciesData.names.find((item) => item.language.name === "ko")?.name || pokemonData.name;
  const image =
    pokemonData.sprites.other?.["official-artwork"]?.front_default || pokemonData.sprites.front_default;

  if (!image) {
    throw new Error("이미지가 없는 포켓몬입니다.");
  }

  const primaryType = pokemonData.types?.[0]?.type?.name || "normal";
  return { displayName: koreanName, image, primaryType };
}

function pickRandomIds(pool, count) {
  return shuffle([...pool]).slice(0, count);
}

async function buildQuestion() {
  const pokemonList = [];
  let attempts = 0;

  while (pokemonList.length < 4 && attempts < 20) {
    attempts += 1;
    const candidateIds = pickRandomIds(selectableIds, 8);

    for (const id of candidateIds) {
      if (pokemonList.length >= 4) break;
      try {
        const pokemon = await fetchPokemon(id);
        if (!pokemonList.some((item) => item.displayName === pokemon.displayName)) {
          pokemonList.push(pokemon);
        }
      } catch (_error) {
        // skip invalid candidate
      }
    }
  }

  if (pokemonList.length < 4) {
    throw new Error("문제를 만들 수 없습니다.");
  }

  const answer = pokemonList[randomInt(0, pokemonList.length - 1)];
  await preloadImage(answer.image);

  return {
    answer,
    options: shuffle(
      pokemonList.map((p) => ({
        displayName: p.displayName,
        primaryType: p.primaryType,
      }))
    ),
  };
}

function ensureNextQuestion() {
  if (!nextQuestionPromise) nextQuestionPromise = buildQuestion();
  return nextQuestionPromise;
}

async function consumeNextQuestion() {
  const question = await ensureNextQuestion();
  nextQuestionPromise = buildQuestion();
  return question;
}

function renderChoices(options) {
  choicesEl.innerHTML = "";

  options.forEach((option, index) => {
    const name = option.displayName;
    const typeMeta = TYPE_META[option.primaryType] || TYPE_META.normal;
    const tagText = useEasyMode ? typeMeta.label : "";

    const btn = document.createElement("button");
    btn.className = `choice-btn move-btn move-variant-${index % 4}`;
    btn.dataset.choice = name;

    if (useEasyMode) {
      btn.classList.add("easy-type");
      btn.style.setProperty("--move-bg", typeMeta.color);
    }

    btn.innerHTML = `
      <span class="move-name">${name}</span>
      <span class="move-meta ${tagText ? "" : "only-pp"}">
        <span class="move-tag">${tagText}</span>
        <span class="move-pp">PP --/--</span>
      </span>
    `;
    btn.addEventListener("click", () => checkAnswer(name, btn));
    choicesEl.appendChild(btn);
  });
}

function disableChoicesAndMarkAnswer() {
  Array.from(document.querySelectorAll(".choice-btn")).forEach((btn) => {
    btn.disabled = true;
    if (currentAnswer && btn.dataset.choice === currentAnswer.displayName) {
      btn.classList.add("correct");
    }
  });
}

function goToNextRound() {
  if (!isLoadingRound) loadRound();
}

function finalizeRoundResult() {
  if (round < totalRounds) {
    messageEl.textContent += " (곧 다음 문제로 이동)";
    nextBtn.disabled = false;
    scheduleAutoNext(goToNextRound, AUTO_NEXT_DELAY_MS);
  } else {
    nextBtn.disabled = true;
    scheduleAutoNext(endGame, AUTO_NEXT_DELAY_MS);
  }
}

function checkAnswer(name, clickedBtn) {
  if (answered || !currentAnswer || isPaused) return;
  answered = true;
  clearQuestionTimer();
  revealPokemonImage();
  disableChoicesAndMarkAnswer();

  if (name === currentAnswer.displayName) {
    score += 1;
    scoreEl.textContent = String(score);
    messageEl.textContent = "정답입니다!";
  } else {
    clickedBtn.classList.add("wrong");
    messageEl.textContent = `오답! 정답은 ${currentAnswer.displayName}`;
  }

  finalizeRoundResult();
}

function handleTimeOut() {
  if (answered || !currentAnswer) return;
  answered = true;
  revealPokemonImage();
  disableChoicesAndMarkAnswer();
  messageEl.textContent = `시간초과! 정답은 ${currentAnswer.displayName}`;
  finalizeRoundResult();
}

function setPaused(nextPaused) {
  if (isPaused === nextPaused) return;
  isPaused = nextPaused;

  if (isPaused) {
    pauseMessageBackup = messageEl.textContent;
    pauseOverlayEl.hidden = false;
    pauseBtn.textContent = "재개";
    wasNextEnabledBeforePause = !nextBtn.disabled;
    nextBtn.disabled = true;
    pauseQuestionTimer();
    pauseAutoNext();
    setChoiceButtonsDisabled(true);
    messageEl.textContent = "일시정지 중";
    return;
  }

  pauseOverlayEl.hidden = true;
  pauseBtn.textContent = "일시정지";
  messageEl.textContent = pauseMessageBackup || messageEl.textContent;

  if (!answered) {
    setChoiceButtonsDisabled(false);
    resumeQuestionTimer();
  } else {
    if (wasNextEnabledBeforePause) nextBtn.disabled = false;
    resumeAutoNext();
  }
}

async function loadRound() {
  if (round >= totalRounds) {
    endGame();
    return;
  }

  isLoadingRound = true;
  setPaused(false);
  answered = false;
  clearQuestionTimer();
  setTimerProgress(100);
  round += 1;
  roundEl.textContent = String(round);
  messageEl.textContent = "문제 준비 중...";
  nextBtn.disabled = true;

  try {
    const question = await consumeNextQuestion();
    currentAnswer = question.answer;
    imageEl.src = currentAnswer.image;
    imageEl.alt = `${currentAnswer.displayName} 이미지`;
    maskPokemonImage();

    renderChoices(question.options);
    messageEl.textContent = "정답을 골라보세요!";
    startQuestionTimer();
  } catch (_error) {
    messageEl.textContent = "문제를 불러오지 못했습니다. 다시 시도해주세요.";
    nextBtn.disabled = false;
  } finally {
    isLoadingRound = false;
  }
}

function endGame() {
  clearAutoNextTimer();
  autoNextTarget = null;
  clearQuestionTimer();
  setPaused(false);
  revealPokemonImage();
  setTimerProgress(0);
  messageEl.textContent = `퀴즈 종료! 최종 점수: ${score} / ${totalRounds}`;
  choicesEl.innerHTML = "";
  nextBtn.disabled = true;
  openResultModal();
}

function resetGameState() {
  clearAutoNextTimer();
  autoNextTarget = null;
  clearQuestionTimer();
  score = 0;
  round = 0;
  currentAnswer = null;
  answered = false;
  isLoadingRound = false;
  isPaused = false;
  nextQuestionPromise = null;
  pauseOverlayEl.hidden = true;
  pauseBtn.textContent = "일시정지";
  scoreEl.textContent = "0";
  roundEl.textContent = "0";
  setTimerProgress(100);
  revealPokemonImage();
}

function startGameWithCurrentSetup() {
  totalEl.textContent = String(totalRounds);
  resetGameState();
  showQuizScreen();
  ensureNextQuestion();
  loadRound();
}

function restartGame() {
  closeResultModal();
  startGameWithCurrentSetup();
}

function goHome() {
  closeResultModal();
  resetGameState();
  showSetupScreen();
}

function onStartButtonClick() {
  const result = validateSetup();
  if (!result.ok) {
    setupErrorEl.textContent = result.message;
    return;
  }

  setupErrorEl.textContent = "";
  totalRounds = result.quizCount;
  selectableIds = result.ids;
  useEasyMode = result.easyMode;
  useBlackoutMode = result.blackoutMode;
  applyTheme();
  startGameWithCurrentSetup();
}

nextBtn.addEventListener("click", goToNextRound);
pauseBtn.addEventListener("click", () => setPaused(!isPaused));
homeBtn.addEventListener("click", goHome);
restartBtn.addEventListener("click", restartGame);
modalRestartBtn.addEventListener("click", restartGame);
modalSettingsBtn.addEventListener("click", goHome);
modalEl.addEventListener("click", (event) => {
  if (event.target === modalEl) goHome();
});
startBtn.addEventListener("click", onStartButtonClick);

(async function init() {
  maxPokemonId = await fetchSpeciesCount();
  applyTheme();
  showSetupScreen();
})();