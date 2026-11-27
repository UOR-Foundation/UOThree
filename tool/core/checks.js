// The checks a scene's numbers must pass, written once.
//
// The translator runs these functions when it validates a document. The same file, lifted by the translator, is
// the text of these definitions in every scene model, where Lean's kernel evaluates them. So the check the tool
// makes and the check the model proves cannot drift apart: they are one source. Written in the dialect uothree lifts.

// A double's bit pattern is finite unless its eleven exponent bits are all ones.
export function finite(bits) {
  return (bits / 4503599627370496n) % 2048n !== 2047n;
}

// Not NaN: finite, or an infinity (exponent all ones, fraction zero).
export function notNan(bits) {
  return finite(bits) || bits % 4503599627370496n === 0n;
}

// The low `fuel` doubles packed in a number, 64 bits each, are all finite.
export function doublesFinite(fuel, packed) {
  if (fuel === 0n) return true;
  const rest = fuel - 1n;
  return finite(packed % 18446744073709551616n) && doublesFinite(rest, packed / 18446744073709551616n);
}

// A matrix is 0 (absent), or a leading 1 followed by sixteen finite doubles: a number from 2^1024 up to 2^1025.
export function matrixOk(matrix) {
  return matrix === 0n || (179769313486231590772930519078902473361797697894230657273430081157732675805500963132708477322407536021120113879871393357658789768814416622492847430639474124377767893424865485276302219601246094119453082952085005768838150682342462881473913110540827237163350510684586298239947245938479716304835356329624224137216n <= matrix && matrix < 359538626972463181545861038157804946723595395788461314546860162315465351611001926265416954644815072042240227759742786715317579537628833244985694861278948248755535786849730970552604439202492188238906165904170011537676301364684925762947826221081654474326701021369172596479894491876959432609670712659248448274432n && doublesFinite(16n, matrix));
}
