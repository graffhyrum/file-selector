export type PreCommitMetric = {
  readonly timestamp: string;
  readonly hook: "pre-commit";
  readonly durationMs: number;
  readonly fileCount: number;
  readonly exitCode: number;
  readonly failedStep: string | null;
};

export type PushMetric = {
  readonly timestamp: string;
  readonly hook: string;
  readonly durationMs: number;
  readonly exitCode: number;
};

export async function appendMetric(
  file: string,
  record: PreCommitMetric | PushMetric,
): Promise<void> {
  const line = `${JSON.stringify(record)}\n`;
  const current = Bun.file(file);
  const previous = (await current.exists()) ? await current.text() : "";
  await Bun.write(file, `${previous}${line}`);
}
