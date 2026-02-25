import { GENERATION_RANGES } from "../core/constants.js";

export function getSelectedGenerations(generationCheckboxEls) {
  return generationCheckboxEls
    .filter((checkbox) => checkbox.checked)
    .map((checkbox) => Number(checkbox.value))
    .sort((a, b) => a - b);
}

export function buildSelectableIds(generations, maxPokemonId) {
  const ids = [];
  generations.forEach((generation) => {
    const [start, end] = GENERATION_RANGES[generation];
    const cappedEnd = Math.min(end, maxPokemonId);
    for (let id = start; id <= cappedEnd; id += 1) ids.push(id);
  });
  return ids;
}

export function validateSetupInput({ generationCheckboxEls, quizCountValue, timeLimitValue, maxPokemonId, easyMode, blackoutMode }) {
  const generations = getSelectedGenerations(generationCheckboxEls);
  if (generations.length === 0) {
    return { ok: false, message: "최소 1개 세대를 선택해주세요." };
  }

  const quizCount = Number(quizCountValue);
  if (!Number.isInteger(quizCount) || quizCount < 1 || quizCount > 100) {
    return { ok: false, message: "퀴즈 수는 1~100 사이로 입력해주세요." };
  }

  const timeLimitSec = Number(timeLimitValue);
  if (![5, 10].includes(timeLimitSec)) {
    return { ok: false, message: "시간 제한은 5초 또는 10초만 선택할 수 있습니다." };
  }

  const ids = buildSelectableIds(generations, maxPokemonId);
  if (ids.length < 4) {
    return { ok: false, message: "선택한 세대에서 문제를 만들 수 없습니다." };
  }

  return {
    ok: true,
    quizCount,
    timeLimitSec,
    ids,
    easyMode,
    blackoutMode,
  };
}
