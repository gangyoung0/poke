import { dom } from "./core/dom.js";
import { createGame } from "./features/game.js";

const game = createGame(dom);
game.init();
