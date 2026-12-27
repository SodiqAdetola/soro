// Machine-readable problems reported by `soro` commands (contracts/tools-cli.md: `--json`).
export type Issue = {
  code: string;
  message?: string;
  unitId?: string;
  lessonId?: string;
  exerciseId?: string;
  itemId?: string;
  sectionId?: string;
  learningItemId?: string;
  tipId?: string;
  packId?: string;
  path?: string;
};

/** Where an issue happened, without its code. */
export type Where = Omit<Issue, 'code'>;
