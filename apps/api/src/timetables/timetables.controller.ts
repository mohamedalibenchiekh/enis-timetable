import {
  BadRequestException,
  Body, Controller, Delete, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, Res, StreamableFile, UploadedFiles, UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { TimetablesService } from './timetables.service.js';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const attachment = (name: string) => `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;

@Controller('timetables')
export class TimetablesController {
  constructor(private svc: TimetablesService) {}

  @Get() list() {
    return this.svc.list();
  }

  @Get(':id') get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(id);
  }

  @Delete(':id') async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.svc.remove(id);
    return { ok: true };
  }

  @Post('analyze')
  @UseInterceptors(FilesInterceptor('files', 10, { limits: { fileSize: 50 * 1024 * 1024 } }))
  analyze(
    @UploadedFiles() files: { originalname: string; buffer: Buffer }[],
    @Body('previousTimetableId') previousTimetableId?: string,
    @Body('timetableId') timetableId?: string,
    @Body('confirmDateMismatch') confirmDateMismatch?: string,
  ) {
    if (!files || !files.length) {
      throw new BadRequestException('Aucun fichier sélectionné pour l’importation');
    }
    const fixed = files.map((f) => ({
      originalname: Buffer.from(f.originalname, 'latin1').toString('utf8'),
      buffer: f.buffer,
    }));
    return this.svc.analyzeFiles(fixed, {
      timetableId: timetableId || undefined,
      previousTimetableId: previousTimetableId || undefined,
      confirmDateMismatch: confirmDateMismatch === 'true' || confirmDateMismatch === '1',
    });
  }

  @Post()
  @UseInterceptors(FilesInterceptor('files', 10, { limits: { fileSize: 50 * 1024 * 1024 } }))
  upload(
    @UploadedFiles() files: { originalname: string; buffer: Buffer }[],
    @Body('name') name?: string,
    @Body('timetableId') timetableId?: string,
    @Body('previousTimetableId') previousTimetableId?: string,
    @Body('confirmDateMismatch') confirmDateMismatch?: string,
    @Body('confirmDuplicate') confirmDuplicate?: string,
  ) {
    if (!files || !files.length) {
      throw new BadRequestException('Aucun fichier sélectionné pour l’importation');
    }
    // browsers send file names as latin1 in multipart: restore UTF-8
    const fixed = (files ?? []).map((f) => ({
      originalname: Buffer.from(f.originalname, 'latin1').toString('utf8'),
      buffer: f.buffer,
    }));
    return this.svc.importFiles(fixed, {
      name,
      timetableId: timetableId || undefined,
      previousTimetableId: previousTimetableId || undefined,
      confirmDateMismatch: confirmDateMismatch === 'true' || confirmDateMismatch === '1',
      confirmDuplicate: confirmDuplicate === 'true' || confirmDuplicate === '1',
    });
  }

  @Get(':id/days/:day/preview')
  preview(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('day', ParseIntPipe) day: number,
    @Query('source') source?: string,
    @Query('profile') profile?: string,
  ) {
    return this.svc.dayGrid(id, day, undefined, source as 'rooms' | 'teachers' | 'groups' | undefined, profile || undefined);
  }

  @Get(':id/days/:day/docx')
  async docx(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('day', ParseIntPipe) day: number,
    @Query('profile') profile: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const f = await this.svc.dayDocx(id, day, undefined, profile || undefined);
    res.set({ 'Content-Type': DOCX, 'Content-Disposition': attachment(f.fileName) });
    return new StreamableFile(f.buffer);
  }

  @Get(':id/export.zip')
  async zip(@Param('id', ParseUUIDPipe) id: string, @Query('profile') profile: string | undefined, @Res({ passthrough: true }) res: Response) {
    const buf = await this.svc.zip(id, profile || undefined);
    res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': attachment('Emplois-du-temps.zip') });
    return new StreamableFile(buf);
  }

  @Post(':id/export-to-folder')
  exportToFolder(@Param('id', ParseUUIDPipe) id: string, @Body('dir') dir: string, @Body('profile') profile?: string) {
    return this.svc.exportToFolder(id, dir, profile || undefined);
  }
}
