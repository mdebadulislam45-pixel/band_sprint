import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

function computeCrc32(buf: Buffer): number {
  let crc = ~0;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return ~crc >>> 0;
}

interface ZipSourceEntry {
  name: string;
  content: Buffer;
}

export function buildProjectZipBuffer(rootDir: string = process.cwd()): Buffer {
  const files: ZipSourceEntry[] = [];
  const includeRoots = ['src', 'public'];
  const singleFiles = [
    'index.html',
    'package.json',
    'tsconfig.json',
    'vite.config.ts',
    'server.ts',
    'metadata.json',
    '.env.example',
    'README.md'
  ];

  function walk(currentDir: string, relativePath: string): void {
    if (!fs.existsSync(currentDir)) return;
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const ent of entries) {
      const fullPath = path.join(currentDir, ent.name);
      const relPath = relativePath ? `${relativePath}/${ent.name}` : ent.name;
      if (
        ent.name === 'node_modules' ||
        ent.name === '.git' ||
        ent.name === '.cache' ||
        ent.name === 'dist' ||
        ent.name === 'dist-server' ||
        ent.name.endsWith('.zip') ||
        ent.name.endsWith('.log')
      ) {
        continue;
      }
      if (ent.isDirectory()) {
        walk(fullPath, relPath);
      } else if (ent.isFile()) {
        try {
          const content = fs.readFileSync(fullPath);
          files.push({ name: relPath, content });
        } catch (e) {
          console.warn(`[ZipBuilder] Skipping unreadable file: ${fullPath}`, e);
        }
      }
    }
  }

  for (const root of includeRoots) {
    walk(path.join(rootDir, root), root);
  }

  for (const sf of singleFiles) {
    const full = path.join(rootDir, sf);
    if (fs.existsSync(full)) {
      try {
        files.push({ name: sf, content: fs.readFileSync(full) });
      } catch (e) {
        console.warn(`[ZipBuilder] Skipping unreadable root file: ${full}`, e);
      }
    }
  }

  const localHeaders: Buffer[] = [];
  const centralHeaders: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const crc = computeCrc32(file.content);
    const shouldDeflate = file.content.length > 64;
    const compressed = shouldDeflate ? zlib.deflateRawSync(file.content) : file.content;
    const method = shouldDeflate ? 8 : 0;

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(compressed.length, 18);
    lh.writeUInt32LE(file.content.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);

    const localRecord = Buffer.concat([lh, nameBuf, compressed]);
    localHeaders.push(localRecord);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compressed.length, 20);
    cd.writeUInt32LE(file.content.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);

    centralHeaders.push(Buffer.concat([cd, nameBuf]));
    offset += localRecord.length;
  }

  const centralDirectory = Buffer.concat(centralHeaders);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localHeaders, centralDirectory, eocd]);
}
