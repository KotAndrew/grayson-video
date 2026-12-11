export const APP_VERSION = '1.2.0';

/** Describe the new export, rather than inventing a capture device or location. */
export function createExportMetadata() {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  return {
    export_id: id,
    creation_time: createdAt,
    date: createdAt,
    title: `Grayson0x0 ${id}`,
    artist: 'Grayson0x0',
    author: 'Grayson0x0',
    description: `Video export ${id}`,
    comment: `Created with Grayson0x0; export ${id}`,
    software: `Grayson0x0 ${APP_VERSION}`,
  };
}

export function metadataArguments(metadata, hasAudio) {
  const args = ['-map_metadata:g', '-1', '-map_metadata:s', '-1', '-map_chapters', '-1'];
  for (const [key, value] of Object.entries(metadata)) args.push('-metadata', `${key}=${value}`);
  for (const type of hasAudio ? ['v', 'a'] : ['v']) {
    const stream = `-metadata:s:${type}:0`;
    args.push(stream, `creation_time=${metadata.creation_time}`, stream, 'language=und', stream,
      `handler_name=Grayson0x0 ${type === 'v' ? 'Video' : 'Audio'} ${metadata.export_id}`);
  }
  return args;
}

export function verifyExportMetadata(expected, actual, hasAudio) {
  if (!actual?.format) throw Error('Не удалось проверить метаданные готового файла.');
  for (const [key, value] of Object.entries(expected)) {
    const saved = actual.format[key];
    const matches = key === 'creation_time' ? Date.parse(saved) === Date.parse(value) : saved === value;
    if (!matches) throw Error(`Не удалось записать метаданные: поле ${key}. Попробуйте создать вариант заново.`);
  }
  for (const type of hasAudio ? ['video', 'audio'] : ['video']) {
    const tags = actual[type];
    // Track creation times are stored at whole-second precision by the MP4 muxer.
    if (!tags || Math.floor(Date.parse(tags.creation_time) / 1000) !== Math.floor(Date.parse(expected.creation_time) / 1000)
      || tags.handler_name !== `Grayson0x0 ${type === 'video' ? 'Video' : 'Audio'} ${expected.export_id}`) {
      throw Error(`Не удалось проверить новые метаданные дорожки ${type}.`);
    }
  }
}
