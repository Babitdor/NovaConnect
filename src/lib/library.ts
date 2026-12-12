import type { LibraryFile } from './bots';

/** One line of the Library list: a folder or a file, with how deep it sits. */
export type LibraryRow = { file: LibraryFile; depth: number; label: string };

/** The tree NovaDesk sends (folders first, depth-first), minus what a closed folder hides. */
export function libraryRows(files: LibraryFile[], closed: ReadonlySet<string>): LibraryRow[] {
  return files
    .filter((file) => ![...closed].some((folder) => file.name.startsWith(`${folder}/`)))
    .map((file) => {
      const parts = file.name.split('/');
      return { file, depth: parts.length - 1, label: parts[parts.length - 1] };
    });
}

/** How many files a folder holds, at any depth. */
export function filesIn(files: LibraryFile[], folder: string): number {
  return files.filter((file) => !file.dir && file.name.startsWith(`${folder}/`)).length;
}
