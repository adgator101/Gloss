import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleDrive } from '../server/driveApi.ts';

export default function drive(req: IncomingMessage, res: ServerResponse) {
  if (process.env.GLOSS_OFFLINE_TEST !== '1') {
    res.statusCode = 404;
    res.end();
    return;
  }
  return handleDrive(req, res, process.env);
}
