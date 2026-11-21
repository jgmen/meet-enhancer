function pdf(twoPages = false) {
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R >>','<< /Length 0 >>\nstream\n\nendstream'];
  if (twoPages) {
    objects[1] = '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>'
    objects.push(objects[2].replace('4 0 R', '6 0 R'))
    const drawing = '1 0 0 rg 100 100 300 300 re f'
    objects.push('<< /Length ' + drawing.length + ' >>\nstream\n' + drawing + '\nendstream')
  }
  let data='%PDF-1.4\n';const offsets=[0];
  objects.forEach((v,i)=>{offsets.push(Buffer.byteLength(data));data+=`${i+1} 0 obj\n${v}\nendobj\n`;});
  const xref=Buffer.byteLength(data);data+=`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`+offsets.slice(1).map(o=>`${String(o).padStart(10,'0')} 00000 n \n`).join('');
  return Buffer.from(data+`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
}
module.exports = pdf;
