import {
  AUTO_NEXT_DELAY_MS,
  DEFAULT_MAX_POKEMON_ID,
  DEFAULT_QUIZ_TIME_LIMIT_SEC,
  TYPE_META,
} from "../core/constants.js";
import { randomInt, shuffle, preloadImage } from "../core/utils.js";
import { fetchPokemon, fetchSpeciesCount } from "../services/pokeapi.js";
import { validateSetupInput } from "./setup.js";

export function createGame(dom) {
  const state = {
    score: 0,
    round: 0,
    totalRounds: 10,
    currentAnswer: null,
    answered: false,
    maxPokemonId: DEFAULT_MAX_POKEMON_ID,
    selectableIds: [],
    useEasyMode: false,
    useBlackoutMode: true,
    questionTimeLimitSec: DEFAULT_QUIZ_TIME_LIMIT_SEC,

    isLoadingRound: false,
    isPaused: false,
    pauseMessageBackup: "",
    wasNextEnabledBeforePause: false,

    questionTimer: null,
    questionDeadline: 0,
    remainingQuestionMs: DEFAULT_QUIZ_TIME_LIMIT_SEC * 1000,

    autoNextTimer: null,
    autoNextTarget: null,
    autoNextStartedAt: 0,
    remainingAutoNextMs: 0,

    nextQuestionPromise: null,
  };

  function applyTheme() {
    document.body.dataset.theme = "dot";
  }

  function showScreen(screen) {
    dom.introScreenEl.hidden = screen !== "intro";
    dom.setupScreenEl.hidden = screen !== "setup";
    dom.quizScreenEl.hidden = screen !== "quiz";
  }

  function setTimerProgress(percent) {
    dom.timerBarEl.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  }

  function getQuestionLimitMs() {
    return state.questionTimeLimitSec * 1000;
  }

  function maskPokemonImage() {
    if (state.useBlackoutMode) dom.imageEl.classList.add("blackout");
    else dom.imageEl.classList.remove("blackout");
  }

  function revealPokemonImage() {
    dom.imageEl.classList.remove("blackout");
  }

  function setChoiceButtonsDisabled(disabled) {
    Array.from(document.querySelectorAll(".choice-btn")).forEach((btn) => {
      btn.disabled = disabled;
    });
  }

  function clearQuestionTimer() {
    if (state.questionTimer) {
      clearInterval(state.questionTimer);
      state.questionTimer = null;
    }
  }

  function startQuestionTimer(durationMs = getQuestionLimitMs()) {
    clearQuestionTimer();
    state.remainingQuestionMs = durationMs;
    state.questionDeadline = Date.now() + durationMs;

    state.questionTimer = setInterval(() => {
      if (state.answered || state.isPaused) return;

      state.remainingQuestionMs = Math.max(0, state.questionDeadline - Date.now());
      setTimerProgress((state.remainingQuestionMs / getQuestionLimitMs()) * 100);

      if (state.remainingQuestionMs <= 0) {
        clearQuestionTimer();
        setTimerProgress(0);
        handleTimeOut();
      }
    }, 100);
  }

  function pauseQuestionTimer() {
    if (!state.questionTimer) return;
    state.remainingQuestionMs = Math.max(0, state.questionDeadline - Date.now());
    clearQuestionTimer();
  }

  function resumeQuestionTimer() {
    if (state.answered || state.isLoadingRound || state.remainingQuestionMs <= 0) return;
    startQuestionTimer(state.remainingQuestionMs);
  }

  function clearAutoNextTimer() {
    if (state.autoNextTimer) {
      clearTimeout(state.autoNextTimer);
      state.autoNextTimer = null;
    }
  }

  function scheduleAutoNext(targetFn, delayMs) {
    clearAutoNextTimer();
    state.autoNextTarget = targetFn;
    state.remainingAutoNextMs = delayMs;
    state.autoNextStartedAt = Date.now();

    state.autoNextTimer = setTimeout(() => {
      clearAutoNextTimer();
      state.remainingAutoNextMs = 0;
      const fn = state.autoNextTarget;
      state.autoNextTarget = null;
      if (typeof fn === "function") fn();
    }, delayMs);
  }

  function pauseAutoNext() {
    if (!state.autoNextTimer) return;
    state.remainingAutoNextMs = Math.max(
      0,
      state.remainingAutoNextMs - (Date.now() - state.autoNextStartedAt)
    );
    clearAutoNextTimer();
  }

  function resumeAutoNext() {
    if (!state.autoNextTarget || state.remainingAutoNextMs <= 0) return;
    scheduleAutoNext(state.autoNextTarget, state.remainingAutoNextMs);
  }

  function getResultComment(value, total) {
    const ratio = value / total;
    if (ratio === 1) return "완벽해요! 포켓몬 마스터 인정";
    if (ratio >= 0.8) return "아주 잘했어요! 거의 마스터 수준!";
    if (ratio >= 0.6) return "좋아요! 감이 꽤 좋네요.";
    if (ratio >= 0.4) return "나쁘지 않아요. 몇 번 더 도전해봐요.";
    return "다시 도전하면 금방 늘어요!";
  }

  function openResultModal() {
    dom.modalScoreEl.textContent = `${state.score} / ${state.totalRounds}점`;
    dom.modalCommentEl.textContent = getResultComment(state.score, state.totalRounds);
    dom.modalEl.hidden = false;
  }

  function closeResultModal() {
    dom.modalEl.hidden = true;
  }

  function validateSetup() {
    return validateSetupInput({
      generationCheckboxEls: dom.generationCheckboxEls,
      quizCountValue: dom.quizCountInputEl.value,
      timeLimitValue: dom.timeLimitInputEl.value,
      maxPokemonId: state.maxPokemonId,
      easyMode: dom.easyModeInputEl.checked,
      blackoutMode: dom.blackoutModeInputEl.checked,
    });
  }

  function pickRandomIds(pool, count) {
    return shuffle([...pool]).slice(0, count);
  }

  async function buildQuestion() {
    const pokemonList = [];
    let attempts = 0;

    while (pokemonList.length < 4 && attempts < 20) {
      attempts += 1;
      const candidateIds = pickRandomIds(state.selectableIds, 8);

      for (const id of candidateIds) {
        if (pokemonList.length >= 4) break;
        try {
          const pokemon = await fetchPokemon(id);
          if (!pokemonList.some((item) => item.displayName === pokemon.displayName)) {
            pokemonList.push(pokemon);
          }
        } catch {
          // skip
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
        pokemonList.map((pokemon) => ({
          displayName: pokemon.displayName,
          primaryType: pokemon.primaryType,
        }))
      ),
    };
  }

  function ensureNextQuestion() {
    if (!state.nextQuestionPromise) state.nextQuestionPromise = buildQuestion();
    return state.nextQuestionPromise;
  }

  async function consumeNextQuestion() {
    const question = await ensureNextQuestion();
    state.nextQuestionPromise = buildQuestion();
    return question;
  }

  function renderChoices(options) {
    dom.choicesEl.innerHTML = "";

    options.forEach((option, index) => {
      const typeMeta = TYPE_META[option.primaryType] || TYPE_META.normal;
      const tagText = state.useEasyMode ? typeMeta.label : "";

      const btn = document.createElement("button");
      btn.className = `choice-btn move-btn move-variant-${index % 4}`;
      btn.dataset.choice = option.displayName;

      if (state.useEasyMode) {
        btn.classList.add("easy-type");
        btn.style.setProperty("--move-bg", typeMeta.color);
      }

      btn.innerHTML = `
        <span class="move-name">${option.displayName}</span>
        <span class="move-meta ${tagText ? "" : "only-pp"}">
          <span class="move-tag">${tagText}</span>
          <span class="move-pp">PP --/--</span>
        </span>
      `;

      btn.addEventListener("click", () => checkAnswer(option.displayName, btn));
      dom.choicesEl.appendChild(btn);
    });
  }

  function disableChoicesAndMarkAnswer() {
    Array.from(document.querySelectorAll(".choice-btn")).forEach((btn) => {
      btn.disabled = true;
      if (state.currentAnswer && btn.dataset.choice === state.currentAnswer.displayName) {
        btn.classList.add("correct");
      }
    });
  }

  function goToNextRound() {
    if (!state.isLoadingRound) loadRound();
  }

  function finalizeRoundResult() {
    if (state.round < state.totalRounds) {
      dom.messageEl.textContent += " (곧 다음 문제로 이동)";
      dom.nextBtn.disabled = false;
      scheduleAutoNext(goToNextRound, AUTO_NEXT_DELAY_MS);
    } else {
      dom.nextBtn.disabled = true;
      scheduleAutoNext(endGame, AUTO_NEXT_DELAY_MS);
    }
  }

  function checkAnswer(name, clickedBtn) {
    if (state.answered || !state.currentAnswer || state.isPaused) return;
    state.answered = true;

    clearQuestionTimer();
    revealPokemonImage();
    disableChoicesAndMarkAnswer();

    if (name === state.currentAnswer.displayName) {
      state.score += 1;
      dom.scoreEl.textContent = String(state.score);
      dom.messageEl.textContent = "정답입니다!";
    } else {
      clickedBtn.classList.add("wrong");
      dom.messageEl.textContent = `오답! 정답은 ${state.currentAnswer.displayName}`;
    }

    finalizeRoundResult();
  }

  function handleTimeOut() {
    if (state.answered || !state.currentAnswer) return;
    state.answered = true;
    revealPokemonImage();
    disableChoicesAndMarkAnswer();
    dom.messageEl.textContent = `시간초과! 정답은 ${state.currentAnswer.displayName}`;
    finalizeRoundResult();
  }

  function setPaused(nextPaused) {
    if (state.isPaused === nextPaused) return;
    state.isPaused = nextPaused;

    if (state.isPaused) {
      state.pauseMessageBackup = dom.messageEl.textContent;
      dom.pauseOverlayEl.hidden = false;
      dom.pauseBtn.textContent = "재개";
      state.wasNextEnabledBeforePause = !dom.nextBtn.disabled;
      dom.nextBtn.disabled = true;
      pauseQuestionTimer();
      pauseAutoNext();
      setChoiceButtonsDisabled(true);
      dom.messageEl.textContent = "일시정지 중";
      return;
    }

    dom.pauseOverlayEl.hidden = true;
    dom.pauseBtn.textContent = "일시정지";
    dom.messageEl.textContent = state.pauseMessageBackup || dom.messageEl.textContent;

    if (!state.answered) {
      setChoiceButtonsDisabled(false);
      resumeQuestionTimer();
    } else {
      if (state.wasNextEnabledBeforePause) dom.nextBtn.disabled = false;
      resumeAutoNext();
    }
  }

  async function loadRound() {
    if (state.round >= state.totalRounds) {
      endGame();
      return;
    }

    state.isLoadingRound = true;
    setPaused(false);
    state.answered = false;
    clearQuestionTimer();
    setTimerProgress(100);

    state.round += 1;
    dom.roundEl.textContent = String(state.round);
    dom.messageEl.textContent = "문제 준비 중...";
    dom.nextBtn.disabled = true;

    try {
      const question = await consumeNextQuestion();
      state.currentAnswer = question.answer;

      dom.imageEl.src = state.currentAnswer.image;
      dom.imageEl.alt = `${state.currentAnswer.displayName} 이미지`;
      maskPokemonImage();

      renderChoices(question.options);
      dom.messageEl.textContent = "정답을 골라보세요!";
      startQuestionTimer();
    } catch {
      dom.messageEl.textContent = "문제를 불러오지 못했습니다. 다시 시도해주세요.";
      dom.nextBtn.disabled = false;
    } finally {
      state.isLoadingRound = false;
    }
  }

  function endGame() {
    clearAutoNextTimer();
    state.autoNextTarget = null;
    clearQuestionTimer();
    setPaused(false);
    revealPokemonImage();
    setTimerProgress(0);

    dom.messageEl.textContent = `퀴즈 종료! 최종 점수: ${state.score} / ${state.totalRounds}`;
    dom.choicesEl.innerHTML = "";
    dom.nextBtn.disabled = true;

    openResultModal();
  }

  function resetGameState() {
    clearAutoNextTimer();
    state.autoNextTarget = null;
    clearQuestionTimer();

    state.score = 0;
    state.round = 0;
    state.currentAnswer = null;
    state.answered = false;
    state.isLoadingRound = false;
    state.isPaused = false;
    state.nextQuestionPromise = null;

    dom.pauseOverlayEl.hidden = true;
    dom.pauseBtn.textContent = "일시정지";
    dom.scoreEl.textContent = "0";
    dom.roundEl.textContent = "0";
    state.remainingQuestionMs = getQuestionLimitMs();
    setTimerProgress(100);
    revealPokemonImage();
  }

  function startGameWithCurrentSetup() {
    dom.totalEl.textContent = String(state.totalRounds);
    resetGameState();
    showScreen("quiz");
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
    showScreen("intro");
  }

  function goSetup() {
    closeResultModal();
    showScreen("setup");
  }

  function onStartButtonClick() {
    const result = validateSetup();
    if (!result.ok) {
      dom.setupErrorEl.textContent = result.message;
      return;
    }

    dom.setupErrorEl.textContent = "";
    state.totalRounds = result.quizCount;
    state.questionTimeLimitSec = result.timeLimitSec;
    state.selectableIds = result.ids;
    state.useEasyMode = result.easyMode;
    state.useBlackoutMode = result.blackoutMode;

    applyTheme();
    startGameWithCurrentSetup();
  }

  function bindEvents() {
    dom.introStartBtn.addEventListener("click", goSetup);
    dom.setupBackBtn.addEventListener("click", goHome);
    dom.startBtn.addEventListener("click", onStartButtonClick);

    dom.nextBtn.addEventListener("click", goToNextRound);
    dom.pauseBtn.addEventListener("click", () => setPaused(!state.isPaused));
    dom.homeBtn.addEventListener("click", goHome);
    dom.restartBtn.addEventListener("click", restartGame);

    dom.modalRestartBtn.addEventListener("click", restartGame);
    dom.modalSettingsBtn.addEventListener("click", goHome);
    dom.modalEl.addEventListener("click", (event) => {
      if (event.target === dom.modalEl) goHome();
    });
  }

  function init() {
    applyTheme();
    showScreen("intro");
    bindEvents();

    fetchSpeciesCount()
      .then((count) => {
        state.maxPokemonId = count;
      })
      .catch(() => {
        state.maxPokemonId = DEFAULT_MAX_POKEMON_ID;
      });
  }

  return {
    init,
  };
}
