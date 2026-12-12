#!/usr/bin/env node
// v0.1 compatibility shim: the board moved to skills/project-brain/scripts/project-brain-board.js.
const board = require('../skills/project-brain/scripts/project-brain-board.js');

module.exports = board;
if (require.main === module) board.main();
