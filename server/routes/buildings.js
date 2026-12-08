import express, { Router } from 'express';
import { buildBuildingWorkbook, xlsxToRows } from '../services/exportBuildings.js';

const router = Router();

// 物件リスト（Excel）→ 表  POST /api/buildings/xlsx-rows（本文は .xlsx ファイルそのもの）
router.post('/xlsx-rows', express.raw({ type: '*/*', limit: '15mb' }), async (req, res) => {
  try {
    if (!req.body?.length) return res.status(400).json({ error: 'ファイルが空です' });
    res.json(await xlsxToRows(req.body));
  } catch (e) {
    res.status(400).json({ error: `Excelを読み込めませんでした（.xlsx 形式か確認してください）: ${e.message}` });
  }
});

// 建物配布リスト Excel  POST /api/buildings/export-xlsx
router.post('/export-xlsx', express.json({ limit: '30mb' }), async (req, res) => {
  try {
    const { buffer, title } = await buildBuildingWorkbook(req.body || {});
    const filename = `${title}.xlsx`.replace(/[\\/:*?"<>|]/g, '_');
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', `attachment; filename="buildings.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.send(buffer);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
