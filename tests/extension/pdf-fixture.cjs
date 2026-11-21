function pdf() {
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R >>','<< /Length 0 >>\nstream\n\nendstream'];
  let data='%PDF-1.4\n';const offsets=[0];
  objects.forEach((v,i)=>{offsets.push(Buffer.byteLength(data));data+=`${i+1} 0 obj\n${v}\nendobj\n`;});
  const xref=Buffer.byteLength(data);data+=`xref\n0 5\n0000000000 65535 f \n`+offsets.slice(1).map(o=>`${String(o).padStart(10,'0')} 00000 n \n`).join('');
  return Buffer.from(data+`trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
}
module.exports = pdf;
