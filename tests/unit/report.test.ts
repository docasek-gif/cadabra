import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearBreadcrumbs, track } from '../../src/log/breadcrumbs';
import { recordError } from '../../src/log/errorLog';
import { clearAll } from '../../src/log/idb';
import {
  describeDevice,
  formatReport,
  MAX_NOTE,
  readReport,
  reportFileName,
  reportNow,
} from '../../src/log/report';
import { setReportContext } from '../../src/log/reportContext';
import { box, cylinder, text } from '../../src/model/featureTree';
import { newProject } from '../../src/project/project';

const project = newProject({
  name: 'Pencil cup',
  tree: {
    version: 1,
    features: [box(), { ...cylinder(), mode: 'hole' }, { ...text(), text: 'SECRETWORD' }],
  },
});

describe('problem report', () => {
  beforeEach(async () => {
    await clearAll();
    clearBreadcrumbs();
    localStorage.clear();
    setReportContext({ teen: false, screen: 'Kid workspace', build: () => null });
  });

  it('puts a plain summary on top and the log below', async () => {
    setReportContext({
      teen: false,
      screen: 'Kid workspace',
      build: () => ({ project, saveStatus: 'saved' }),
    });
    track('add box');
    await recordError('error', new Error('first'));
    await recordError('engine', new Error('kernel failed: fuse\nsecond line'));
    const report = formatReport(await readReport(reportNow()));
    const [summary, technical] = report.split('TECHNICAL DETAILS') as [string, string];
    expect(summary).toContain('Mode: Kid');
    expect(summary).toContain('Units: inches');
    expect(summary).toContain('Version: Cadabra 0.1.0');
    expect(summary).toContain('Screen: Kid workspace');
    expect(summary).toContain('Open build: "Pencil cup"');
    expect(summary).toContain('Shapes: 3 (box 1, cylinder 1, text 1; holes 1)');
    expect(summary).toContain('Errors on record: 2 (app 1, 3D engine 1)');
    expect(summary).toMatch(/Latest error: .*the 3D engine reported "kernel failed: fuse"\./);
    expect(summary).not.toContain('second line');
    expect(summary).not.toContain('Stack');
    expect(technical).toContain('Message: first');
    expect(technical).toContain('second line');
    expect(technical).toContain('add box');
    // Facts about the build, never what is in it.
    expect(report).not.toContain('SECRETWORD');
    expect(report).not.toContain("couldn't be read");
  });

  it('works with no build and no errors, and still lists the latest steps', async () => {
    track('open settings');
    const report = formatReport(await readReport(reportNow('Home')));
    expect(report).toContain('Screen: Home');
    expect(report).toContain('Open build: none');
    expect(report).toContain('Errors on record: none');
    expect(report).toContain('Latest error: none');
    expect(report).toContain('open settings');
  });

  it("adds the teen's note only when there is one", () => {
    const data = reportNow();
    expect(formatReport(data, '   ')).not.toContain('What I was trying to do');
    expect(formatReport(data, ' cut a slot ')).toContain('What I was trying to do:\ncut a slot\n');
    expect(formatReport(data, 'x'.repeat(2000))).not.toContain('x'.repeat(MAX_NOTE + 1));
  });

  it('never throws on odd data', () => {
    setReportContext({
      teen: true,
      screen: 'x',
      build: () => {
        throw new Error('no editor');
      },
    });
    expect(formatReport(reportNow())).toContain('Open build: could not be read');
    setReportContext({
      teen: true,
      screen: 'x',
      build: () => ({ project: { name: 'Odd' } as never, saveStatus: 'saved' }),
    });
    expect(formatReport(reportNow())).toContain('Open build: "Odd"');
    const data = reportNow();
    const bad = [{ time: 'nonsense', kind: 'error', message: undefined }] as never;
    expect(formatReport({ ...data, entries: bad })).toContain('nonsense');
    expect(formatReport({ ...data, entries: [null] as never })).toContain('TECHNICAL DETAILS');
  });

  it('names the file by day and time', () => {
    expect(reportFileName(new Date(2026, 0, 5, 9, 7))).toBe('cadabra-report-2026-01-05-0907.txt');
  });

  it('describes the device in plain words', () => {
    const ipad =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
    expect(describeDevice(ipad, 5)).toBe('iPad · Safari 17');
    expect(describeDevice(ipad, 0)).toBe('Mac · Safari 17');
    expect(
      describeDevice('Mozilla/5.0 (Windows NT 10.0) Chrome/126.0 Safari/537.36 Edg/126.0.1', 0),
    ).toBe('Windows PC · Edge 126');
    expect(describeDevice('Mozilla/5.0 (Linux; Android 9; KFTRWI) Silk/120.1', 5)).toBe(
      'Fire tablet · Silk 120',
    );
    expect(describeDevice('', 0)).toBe('Unknown device');
  });
});
