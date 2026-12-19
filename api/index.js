'use strict';

const { createServer } = require('../server');

let server;

module.exports = function fitstreakVercelHandler(request, response) {
  if (!server) server = createServer();
  server.emit('request', request, response);
};
