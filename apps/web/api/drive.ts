import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleDrive } from '../server/driveApi.ts';

export default function drive(req: IncomingMessage, res: ServerResponse) {
  return handleDrive(req, res, process.env);
}
