/** Usage telemetry for feature commands, shared by the features. Never lets telemetry break a run. */
import { ToolError } from '../core/tool';
import { errorType, type RunOutcome } from '../core/telemetry-format';
import { trackBug, trackToolRun } from '../telemetry';

/** Runs a command body with usage telemetry, like the tools do. Never lets telemetry break a run. */
export async function tracked(id: string, outputMode: string, ranges: number, body: () => Promise<RunOutcome> | RunOutcome) {
  const started = Date.now();
  let outcome: RunOutcome = 'ok';
  let failure: unknown;
  try {
    outcome = await body();
  } catch (err) {
    failure = err;
    outcome = err instanceof ToolError ? 'inputError' : 'bug';
  }
  try {
    trackToolRun({
      toolId: id.replace(/^multitool\./, ''),
      source: 'command',
      ranges,
      wholeDocument: false,
      outputMode,
      outcome,
      durationMs: Date.now() - started,
      errorType: failure === undefined ? undefined : errorType(failure),
    });
    if (outcome === 'bug') trackBug(failure, id.replace(/^multitool\./, ''));
  } catch {
    // Telemetry must never affect the user.
  }
  if (failure !== undefined) throw failure;
}
