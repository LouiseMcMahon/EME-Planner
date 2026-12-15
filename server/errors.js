'use strict';
/* An error that carries the HTTP status to answer with. Shared by the routes, the QRZ client and the stores. */
const httpError = (status, message) => Object.assign(new Error(message), { status });
module.exports = { httpError };
