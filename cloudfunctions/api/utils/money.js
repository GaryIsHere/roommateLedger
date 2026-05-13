function yuanToFen(yuan) {
  return Math.round(yuan * 100);
}

function fenToYuan(fen) {
  return (fen / 100).toFixed(2);
}

function fenToYuanRaw(fen) {
  return fen / 100;
}

module.exports = { yuanToFen, fenToYuan, fenToYuanRaw };
