import { describe, expect, it } from 'vitest';
import { safeExportName } from './native-export';
describe('native export file names',()=>{
  it('preserves a safe name',()=>expect(safeExportName('clip editado.mp4')).toBe('clip editado.mp4'));
  it('removes slash and control characters',()=>expect(safeExportName('../a\\b\u0000.mp4')).toBe('.._a_b_.mp4'));
  it('rejects empty or special path names',()=>{expect(safeExportName('..')).toBe('ritvena-export');expect(safeExportName(' ')).toBe('ritvena-export')});
  it('limits file name length',()=>expect(safeExportName('a'.repeat(300)).length).toBe(180));
});
