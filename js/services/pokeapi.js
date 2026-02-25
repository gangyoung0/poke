import { DEFAULT_MAX_POKEMON_ID, POKEAPI_BASE } from "../core/constants.js";

export async function fetchSpeciesCount() {
  const response = await fetch(`${POKEAPI_BASE}/pokemon-species?limit=1`);
  if (!response.ok) return DEFAULT_MAX_POKEMON_ID;

  const data = await response.json();
  return Number.isInteger(data.count) ? data.count : DEFAULT_MAX_POKEMON_ID;
}

export async function fetchPokemon(id) {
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

  if (!image) throw new Error("이미지가 없는 포켓몬입니다.");

  const primaryType = pokemonData.types?.[0]?.type?.name || "normal";
  return { displayName: koreanName, image, primaryType };
}
