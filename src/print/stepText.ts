// Small text touches for a STEP file. The CAD kernel writes the geometry; the part's name
// and the file's header are filled in here, because the kernel would write letters like é or ü
// raw, and older CAD programs read those wrong. Pure, no kernel.

/** The part's name while the kernel writes the file. Replaced by the real name afterwards. */
export const NAME_MARK = 'CADABRA-NAME';
/** The kernel adds a number to it, counting the files it has written. */
const MARKED = new RegExp(`'${NAME_MARK}(?: \\d+)?'`, 'g');
export const isMarked = (text: string): boolean => text.search(MARKED) >= 0;

/**
 * Text as a STEP string (ISO 10303-21), without the quotes around it: quotes and backslashes
 * are doubled, everything outside plain ASCII becomes \X2\....\X0\, control characters go.
 */
export function stepString(s: string): string {
  let out = '';
  let wide = '';
  const flush = () => {
    if (wide) out += `\\X2\\${wide}\\X0\\`;
    wide = '';
  };
  // UTF-16 units, four hex digits each.
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 32 || c === 127) continue;
    if (c > 126) {
      wide += c.toString(16).toUpperCase().padStart(4, '0');
      continue;
    }
    flush();
    const ch = s[i]!;
    out += ch === "'" ? "''" : ch === '\\' ? '\\\\' : ch;
  }
  flush();
  return out;
}

/** Put the part's name in the file, and say in the header which program made it. */
export function labelStep(text: string, name: string): string {
  const safe = stepString(name.trim() || 'build');
  const end = text.indexOf('ENDSEC;');
  const header = text
    .slice(0, end)
    // Functions as replacements: a name with a "$" in it stays as it is.
    .replace(/FILE_DESCRIPTION\(\('[^']*'\)/, () => "FILE_DESCRIPTION(('Cadabra part')")
    .replace(/FILE_NAME\(\s*'[^']*'/, () => `FILE_NAME('${safe}'`)
    .replace(/\('Author'\)/, () => "('')")
    .replace(/\(\s*'Open CASCADE'\s*\)/, () => "('')")
    .replace(/'Open CASCADE [\d.]+'/, () => "'Cadabra'");
  return header + text.slice(end).replace(MARKED, () => `'${safe}'`);
}
