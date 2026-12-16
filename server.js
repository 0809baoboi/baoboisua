const express = require('express');
const path = require('path');
const cloudinary = require('cloudinary').v2;

const app = express();
const PORT = process.env.PORT || 3000;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

const MILK_FOLDER = 'baoboi_milk_logs';
const GROWTH_FOLDER = 'baoboi_growth_logs';
const ADMIN_PASSWORD = process.env.UPLOAD_PASSWORD || '1234';

app.use(express.json());

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

function parseContext(rawContext) {
  if (!rawContext) return {};
  if (rawContext.custom && typeof rawContext.custom === 'object') {
    return rawContext.custom;
  }
  if (typeof rawContext === 'string') {
    const out = {};
    rawContext.split('|').forEach((pair) => {
      const idx = pair.indexOf('=');
      if (idx > -1) {
        out[pair.slice(0, idx)] = pair.slice(idx + 1);
      }
    });
    return out;
  }
  return {};
}

// --- API SỮA ---

// Lấy toàn bộ lịch sử cữ sữa
app.get('/api/milk', async (req, res) => {
  try {
    const result = await cloudinary.api.resources({
      type: 'upload',
      resource_type: 'raw',
      prefix: `${MILK_FOLDER}/`,
      max_results: 500,
      context: true
    });

    const records = (result.resources || [])
      .map((item) => {
        const ctx = parseContext(item.context);
        return {
          id: item.public_id,
          kid: ctx.kid || 'bao',
          amount: Number(ctx.amount) || 0,
          milkType: ctx.milkType || 'Sữa công thức',
          date: ctx.date || '',
          time: ctx.time || '00:00',
          note: ctx.note || '',
          createdAt: item.created_at
        };
      })
      .filter((r) => r.date && r.amount > 0);

    records.sort((a, b) => {
      const dtA = `${a.date} ${a.time}`;
      const dtB = `${b.date} ${b.time}`;
      return dtB.localeCompare(dtA);
    });

    res.json(records);
  } catch (err) {
    console.error('Lỗi tải dữ liệu sữa:', err);
    res.status(500).json({ error: 'Không tải được dữ liệu cữ sữa' });
  }
});

// Thêm cữ sữa mới
app.post('/api/milk', async (req, res) => {
  try {
    const { kid, amount, milkType, date, time, note, password } = req.body || {};

    if (password !== ADMIN_PASSWORD) {
      return res.status(401).json({ error: 'Sai mật khẩu xác nhận!' });
    }

    const ml = Number(amount);
    if (!kid || !date || !time || !ml || ml <= 0) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ bé, ngày, giờ và lượng sữa (ml).' });
    }

    const cleanNote = String(note || '').replace(/[|=]/g, ' ').trim().slice(0, 120);
    const cleanType = String(milkType || 'Sữa công thức').replace(/[|=]/g, ' ').trim();
    const contextStr = `kid=${kid}|amount=${ml}|milkType=${cleanType}|date=${date}|time=${time}|note=${cleanNote}`;

    const publicId = `${MILK_FOLDER}/${date}_${time.replace(':', '-')}_${kid}_${Date.now()}`;
    const payload = Buffer.from(JSON.stringify({ kid, amount: ml, milkType: cleanType, date, time, note: cleanNote })).toString('base64');
    const dataUri = `data:text/plain;base64,${payload}`;

    const uploaded = await cloudinary.uploader.upload(dataUri, {
      public_id: publicId,
      resource_type: 'raw',
      context: contextStr
    });

    res.json({
      id: uploaded.public_id,
      kid,
      amount: ml,
      milkType: cleanType,
      date,
      time,
      note: cleanNote
    });
  } catch (err) {
    console.error('Lỗi lưu cữ sữa:', err);
    res.status(500).json({ error: 'Không lưu được cữ sữa, thử lại nhé!' });
  }
});

// Xóa cữ sữa nhập nhầm
app.delete('/api/milk', async (req, res) => {
  try {
    const { id, password } = req.body || {};

    if (password !== ADMIN_PASSWORD) {
      return res.status(401).json({ error: 'Sai mật khẩu xác nhận!' });
    }
    if (!id) {
      return res.status(400).json({ error: 'Thiếu mã cữ sữa cần xóa.' });
    }

    await cloudinary.uploader.destroy(id, { resource_type: 'raw' });
    res.json({ success: true });
  } catch (err) {
    console.error('Lỗi xóa cữ sữa:', err);
    res.status(500).json({ error: 'Xóa không thành công.' });
  }
});

// --- API CHIỀU CAO & CÂN NẶNG ---

// Lấy lịch sử chiều cao, cân nặng
app.get('/api/growth', async (req, res) => {
  try {
    const result = await cloudinary.api.resources({
      type: 'upload',
      resource_type: 'raw',
      prefix: `${GROWTH_FOLDER}/`,
      max_results: 200,
      context: true
    });

    const records = (result.resources || [])
      .map((item) => {
        const ctx = parseContext(item.context);
        return {
          id: item.public_id,
          kid: ctx.kid || 'bao',
          date: ctx.date || '',
          weightKg: ctx.weightKg ? Number(ctx.weightKg) : null,
          heightCm: ctx.heightCm ? Number(ctx.heightCm) : null,
          note: ctx.note || '',
          createdAt: item.created_at
        };
      })
      .filter((r) => r.date && ((r.weightKg && r.weightKg > 0) || (r.heightCm && r.heightCm > 0)));

    records.sort((a, b) => b.date.localeCompare(a.date));
    res.json(records);
  } catch (err) {
    console.error('Lỗi tải dữ liệu cân nặng/chiều cao:', err);
    res.status(500).json({ error: 'Không tải được dữ liệu chiều cao, cân nặng' });
  }
});

// Thêm bản ghi chiều cao / cân nặng
app.post('/api/growth', async (req, res) => {
  try {
    const { kid, date, weightKg, heightCm, note, password } = req.body || {};

    if (password !== ADMIN_PASSWORD) {
      return res.status(401).json({ error: 'Sai mật khẩu xác nhận!' });
    }

    const w = weightKg !== '' && weightKg !== undefined && weightKg !== null ? Number(weightKg) : null;
    const h = heightCm !== '' && heightCm !== undefined && heightCm !== null ? Number(heightCm) : null;

    if (!kid || !date || ((!w || w <= 0) && (!h || h <= 0))) {
      return res.status(400).json({ error: 'Nhập ít nhất cân nặng (kg) hoặc chiều cao (cm) và chọn ngày.' });
    }

    const cleanNote = String(note || '').replace(/[|=]/g, ' ').trim().slice(0, 120);
    const contextStr = `kid=${kid}|date=${date}|weightKg=${w || ''}|heightCm=${h || ''}|note=${cleanNote}`;

    const publicId = `${GROWTH_FOLDER}/${date}_${kid}_${Date.now()}`;
    const payload = Buffer.from(JSON.stringify({ kid, date, weightKg: w, heightCm: h, note: cleanNote })).toString('base64');
    const dataUri = `data:text/plain;base64,${payload}`;

    const uploaded = await cloudinary.uploader.upload(dataUri, {
      public_id: publicId,
      resource_type: 'raw',
      context: contextStr
    });

    res.json({
      id: uploaded.public_id,
      kid,
      date,
      weightKg: w,
      heightCm: h,
      note: cleanNote
    });
  } catch (err) {
    console.error('Lỗi lưu cân nặng/chiều cao:', err);
    res.status(500).json({ error: 'Không lưu được chỉ số, thử lại nhé!' });
  }
});

// Xóa bản ghi chiều cao / cân nặng
app.delete('/api/growth', async (req, res) => {
  try {
    const { id, password } = req.body || {};

    if (password !== ADMIN_PASSWORD) {
      return res.status(401).json({ error: 'Sai mật khẩu xác nhận!' });
    }
    if (!id) {
      return res.status(400).json({ error: 'Thiếu mã bản ghi cần xóa.' });
    }

    await cloudinary.uploader.destroy(id, { resource_type: 'raw' });
    res.json({ success: true });
  } catch (err) {
    console.error('Lỗi xóa chỉ số:', err);
    res.status(500).json({ error: 'Xóa không thành công.' });
  }
});

app.listen(PORT, () => {
  console.log(`Milk & Growth tracker running on port ${PORT}`);
});
