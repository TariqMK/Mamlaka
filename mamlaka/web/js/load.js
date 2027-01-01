// Reads the files that belong to the app: the maps and the fonts.
const WAITS = [100, 400, 1500]; // Milliseconds before each new attempt.

/**
 * Read one file as 'json' or 'arrayBuffer'. On Windows a request can fail although the file is there,
 * so try again and log the exact reason. A file that the server does not have fails at once.
 */
export async function readPart(name, kind, { get = fetch, log = window.logLine, waits = WAITS } = {}) {
  for (let attempt = 0; ; attempt++) {
    const started = performance.now();
    let problem;
    try {
      const answer = await get(name);
      if (answer.ok) return await answer[kind]();
      if (answer.status === 404) throw new Error(`A part of Mamlaka is missing: ${name}.`);
      problem = `status ${answer.status}`;
    } catch (error) {
      if (error.message.startsWith('A part of Mamlaka')) throw error;
      problem = `${error.name}: ${error.message}`;
    }
    const last = attempt === waits.length;
    log('warning', 'page', `${name} could not be read: ${problem}, after ${Math.round(performance.now() - started)} ms. ${last ? 'No more attempts' : 'Trying again'}`);
    if (last) throw new Error(`A part of Mamlaka could not be read: ${name}.`);
    await new Promise((done) => setTimeout(done, waits[attempt]));
  }
}
