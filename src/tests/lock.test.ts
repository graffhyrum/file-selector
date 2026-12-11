let turn: Promise<void> = Promise.resolve();

export function exclusive<T>(run: () => Promise<T>): Promise<T> {
  const result = turn.then(run, run);
  turn = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}
