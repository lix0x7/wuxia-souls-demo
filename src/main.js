import { Game } from './game/Game.js';

const game = new Game(document.getElementById('game'));
window.__game = game;
game.ready = game.init();
