// Index optional, owner-supplied MP4s by their public Instagram shortcode.
// Only the small JSON list is imported by the Worker.
import {readdirSync,writeFileSync,existsSync} from 'node:fs';
const dir=new URL('./public/reels/',import.meta.url);
const files=existsSync(dir)?readdirSync(dir,{withFileTypes:true}):[];
const codes=files.filter(f=>f.isFile() && /^[A-Za-z0-9_-]{5,64}\.mp4$/.test(f.name))
  .map(f=>f.name.slice(0,-4)).sort();
writeFileSync(new URL('./reel-files.json',import.meta.url),JSON.stringify(codes)+'\n');
