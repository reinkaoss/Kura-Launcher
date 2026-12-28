//! Band extension: treble that was not stored, but is made up from the notes below
//! it or from noise, and then brought to the right loudness.

use super::Error;
use super::bits::Bits;
use super::scale::{Scales, loudness};
use super::spectrum::span;
use super::transform::Frame;

/// Where the made-up part changes over, by the number of units that were stored
/// (13 to 20): the unit where its second and its third stretch start, and which
/// set of tables goes with it.
const STRETCHES: [(usize, usize, usize); 8] = [
    (16, 21, 0),
    (18, 22, 1),
    (20, 22, 2),
    (21, 22, 3),
    (21, 22, 3),
    (23, 24, 4),
    (23, 24, 4),
    (24, 24, 5),
];

fn stretches(units: usize) -> Result<(usize, usize, usize), Error> {
    let at = units.checked_sub(13).ok_or(Error::Damaged)?;
    STRETCHES.get(at).copied().ok_or(Error::Damaged)
}

/// How one channel makes up its treble.
#[derive(Default)]
pub struct Extension {
    mode: u32,
    /// Stay as they are when a frame brings no new ones.
    values: [usize; 4],
    noise: Option<Noise>,
}

impl Extension {
    fn read_mode(&mut self, bits: &mut Bits, set: usize) {
        let mode = bits.read(2);
        self.mode = if set > 2 { mode } else { 4 };
    }

    /// The width in bits of each value that belongs to the mode.
    fn widths(&self, set: usize) -> &'static [u32] {
        match (self.mode, set) {
            (0, 3) => &[5, 4, 3, 3],
            (0, 4) => &[4, 4, 3, 4],
            (0, 5) => &[4, 5],
            (2, 5) => &[6],
            (2, _) => &[6, 6],
            (3, _) => &[4, 4],
            (4, _) => &[3],
            _ => &[],
        }
    }

    fn read_values(&mut self, bits: &mut Bits, set: usize) {
        let widths = self.widths(set);
        for (value, &width) in self.values.iter_mut().zip(widths) {
            *value = bits.read(width) as usize;
        }
    }

    /// Fills the spectrum above the `units` that were stored.
    pub fn apply(&mut self, units: usize, scales: &Scales, spectrum: &mut Frame) {
        let Ok((second, third, set)) = stretches(units) else {
            return;
        };
        let end = third.max(22);
        mirror(spectrum, units, second);
        mirror(spectrum, second, third);
        mirror(spectrum, third, end);
        // A value may date from another mode, and then be too large for the table. It
        // stands for silence here; what the console makes of it is not known.
        let look = |table: &[f64], value: usize| {
            let at = self.values.get(value).copied().unwrap_or(0);
            table.get(at).copied().unwrap_or(0.0)
        };
        match self.mode {
            0 => {
                let (tables, from): (&[&[f64]], _) = match set {
                    3 => (&SET_3, [0, 0, 1, 2, 3]),
                    4 => (&SET_4, [0, 0, 1, 2, 3]),
                    _ => (&SET_5, [0, 1, 1, 0, 0]),
                };
                for (unit, (table, value)) in (units..end - 1).zip(tables.iter().zip(from)) {
                    times(spectrum, unit, unit + 1, look(table, value));
                }
                // The topmost unit is noise.
                self.fill_with_noise(scales, spectrum, end - 1, end);
                times(spectrum, end - 1, end, loudness(scales[units]));
            }
            1 => {
                self.fill_with_noise(scales, spectrum, units, end);
                for (unit, &scale) in scales.iter().enumerate().take(end).skip(units) {
                    times(spectrum, unit, unit + 1, loudness(scale));
                }
            }
            2 => {
                times(spectrum, units, second, look(&LEVELS, 0));
                times(spectrum, second, third, look(&LEVELS, 1));
            }
            3 => {
                let mut level = look(&STARTS, 0);
                let rate = look(&RATES, 1);
                for v in &mut spectrum[span(units, end)] {
                    level *= rate;
                    *v *= level;
                }
            }
            _ => {
                let level = look(&FALLS, 0);
                times(spectrum, units, second, 0.7079468 * level);
                times(spectrum, second, third, 0.5011902 * level);
                times(spectrum, third, end, 0.3548279 * level);
            }
        }
    }

    fn fill_with_noise(&mut self, scales: &Scales, spectrum: &mut Frame, from: usize, to: usize) {
        let seed = 543 * (scales[8] + scales[12] + scales[15] + 1);
        let noise = self.noise.get_or_insert_with(|| Noise::new(seed as u16));
        spectrum[span(from, to)].fill_with(|| f64::from(noise.next()) / 65_535.0 * 2.0 - 1.0);
    }
}

/// Reads what a block says about its treble. True if there is any to be made up.
pub fn read(
    bits: &mut Bits,
    extended: bool,
    units: usize,
    first: &mut Extension,
    second: Option<&mut Extension>,
) -> Result<bool, Error> {
    if !extended {
        // Data for a purpose nobody knows. The reference steps over it as well.
        if bits.flag() {
            bits.skip(2);
            let size = bits.read(5);
            bits.skip(size);
        }
        return Ok(false);
    }
    let (.., set) = stretches(units)?;
    let mut second = second;
    match &mut second {
        Some(second) => second.read_mode(bits, set),
        None => bits.skip(1),
    }
    if !bits.flag() {
        return Ok(false);
    }
    first.read_mode(bits, set);
    let size = bits.read(5);
    if size > 0 {
        let width = |e: &Extension| e.widths(set).iter().sum::<u32>();
        let used = width(first) + second.as_deref().map_or(0, width);
        let Some(spare) = size.checked_sub(used) else {
            return Err(Error::Damaged);
        };
        first.read_values(bits, set);
        if let Some(second) = second {
            second.read_values(bits, set);
        }
        bits.skip(spare);
    }
    Ok(true)
}

/// Fills units `from` to `to` with what is below them, back to front.
fn mirror(spectrum: &mut Frame, from: usize, to: usize) {
    let place = span(from, to);
    let (below, above) = spectrum.split_at_mut(place.start);
    for (v, &source) in above[..place.len()].iter_mut().zip(below.iter().rev()) {
        *v = source;
    }
}

fn times(spectrum: &mut Frame, from: usize, to: usize, factor: f64) {
    for v in &mut spectrum[span(from, to)] {
        *v *= factor;
    }
}

/// The codec's own random numbers (an xorshift). They have to be these, or the noise
/// would not be the one its encoder reckoned with.
struct Noise([u16; 4]);

impl Noise {
    fn new(seed: u16) -> Noise {
        let start = (seed ^ (seed >> 14)).wrapping_mul(0x4d93);
        Noise([3, 2, 1, 0].map(|n: u16| n.wrapping_sub(start)))
    }

    fn next(&mut self) -> u16 {
        let [a, b, c, d] = self.0;
        let t = d ^ (d << 5);
        let next = t ^ a ^ ((t ^ (a >> 5)) >> 4);
        self.0 = [next, a, b, c];
        next
    }
}

const SET_3: [&[f64]; 5] = [
    &[
        0.0, 0.198822, 0.2514343, 0.296051, 0.326355, 0.3771362, 0.3786926, 0.4540405, 0.4877625,
        0.5262451, 0.5447083, 0.5737, 0.6212158, 0.6222839, 0.6560974, 0.6896667, 0.7555542,
        0.7677917, 0.7918091, 0.7971497, 0.8188171, 0.8446045, 0.9790649, 0.9822083, 0.9846191,
        0.9859314, 0.9863586, 0.9863892, 0.9873352, 0.9881287, 0.9898682, 0.991333,
    ],
    &[
        0.0, 0.998291, 0.07592773, 0.7179565, 0.9851379, 0.5340271, 0.9013672, 0.6349182,
        0.7226257, 0.1948547, 0.7628174, 0.9873657, 0.8112183, 0.2715454, 0.9734192, 0.1443787,
        0.4640198, 0.3249207, 0.3790894, 0.08276367, 0.595459, 0.286438, 0.9806824, 0.7929077,
        0.6292114, 0.4887085, 0.2905273, 0.130188, 0.3140869, 0.5482483, 0.4210815, 0.1182861,
    ],
    &[
        0.0, 0.03155518, 0.08581543, 0.1364746, 0.1858826, 0.2368469, 0.2888184, 0.3432617,
        0.4012451, 0.4623108, 0.5271301, 0.5954895, 0.6681213, 0.7448425, 0.8245239, 0.909729,
    ],
    &[
        0.0, 0.04418945, 0.1303711, 0.227356, 0.3395996, 0.4735718, 0.626709, 0.8003845,
    ],
    &[
        0.0, 0.02804565, 0.09683228, 0.1849976, 0.3005981, 0.447052, 0.6168518, 0.8007813,
    ],
];

const SET_4: [&[f64]; 5] = [
    &[
        0.0, 0.270874, 0.3479614, 0.3578186, 0.5083618, 0.5299072, 0.5819092, 0.6381836, 0.7276917,
        0.759552, 0.7878723, 0.9707336, 0.9713135, 0.9736023, 0.9759827, 0.9832458,
    ],
    &[
        0.0, 0.2330627, 0.5891418, 0.717041, 0.2036438, 0.1613464, 0.6668701, 0.9481201, 0.9769897,
        0.5111694, 0.3522644, 0.8209534, 0.293396, 0.975769, 0.5289917, 0.4372253,
    ],
    &[
        0.0, 0.04360962, 0.1056519, 0.1590576, 0.2078857, 0.2572937, 0.3082581, 0.3616028,
        0.4191589, 0.4792175, 0.5438538, 0.6125183, 0.6841125, 0.7589417, 0.8365173, 0.9148254,
    ],
    &[
        0.0, 0.04074097, 0.1164551, 0.2077026, 0.3184509, 0.4532166, 0.6124268, 0.7932129,
    ],
    &[
        0.0,
        0.008880615,
        0.02932739,
        0.05593872,
        0.08825684,
        0.1259155,
        0.1721497,
        0.2270813,
        0.2901611,
        0.3579712,
        0.4334106,
        0.5147095,
        0.6023254,
        0.6956177,
        0.7952881,
        0.8977356,
    ],
];

const SET_5: [&[f64]; 3] = [
    &[
        0.0, 0.0737915, 0.1806335, 0.2687073, 0.3407898, 0.4047546, 0.4621887, 0.5168762,
        0.5703125, 0.6237488, 0.6763611, 0.7288208, 0.7808533, 0.8337708, 0.8874512, 0.941803,
    ],
    &[
        0.0, 0.07980347, 0.1615295, 0.1665649, 0.1822205, 0.2185669, 0.2292175, 0.2456665,
        0.2666321, 0.330658, 0.3330688, 0.3765259, 0.4085083, 0.4400024, 0.4407654, 0.4817505,
        0.4924011, 0.532074, 0.589386, 0.6131287, 0.6212463, 0.6278076, 0.6308899, 0.7660828,
        0.7850647, 0.7910461, 0.7929382, 0.803833, 0.98349, 0.9846191, 0.9852295, 0.9862671,
    ],
    &[
        0.0, 0.608429, 0.3672791, 0.3151855, 0.1488953, 0.2571716, 0.5103455, 0.3311157,
        0.05426025, 0.4254456, 0.7998352, 0.787323, 0.5418701, 0.292511, 0.08468628, 0.1410522,
        0.9819641, 0.960907, 0.03530884, 0.09729004, 0.5758362, 0.9941711, 0.7215576, 0.7183228,
        0.2028809, 0.09588623, 0.2032166, 0.1338806, 0.5003357, 0.187439, 0.9804993, 0.1107788,
    ],
];

const LEVELS: [f64; 64] = [
    0.0004272461,
    0.001312256,
    0.002441406,
    0.003692627,
    0.00491333,
    0.006134033,
    0.007507324,
    0.008972168,
    0.01049805,
    0.01223755,
    0.0140686,
    0.01599121,
    0.01800537,
    0.02026367,
    0.02264404,
    0.025177,
    0.02792358,
    0.0307312,
    0.03344727,
    0.03631592,
    0.03952026,
    0.04275513,
    0.04608154,
    0.04968262,
    0.05355835,
    0.05783081,
    0.06195068,
    0.06677246,
    0.07196045,
    0.07745361,
    0.08319092,
    0.0899353,
    0.09759521,
    0.1056213,
    0.1138916,
    0.1236267,
    0.1348267,
    0.1470337,
    0.1603394,
    0.1755676,
    0.1905823,
    0.2071228,
    0.2245178,
    0.2444153,
    0.2658997,
    0.2897644,
    0.3146057,
    0.3450012,
    0.3766174,
    0.412262,
    0.4505615,
    0.4893799,
    0.5305481,
    0.5731201,
    0.6157837,
    0.6580811,
    0.6985168,
    0.7435303,
    0.7865906,
    0.8302612,
    0.8718567,
    0.9125671,
    0.9575806,
    0.9996643,
];

const STARTS: [f64; 16] = [
    0.3491211, 0.5371094, 0.6782227, 0.7910156, 0.9057617, 1.024902, 1.15625, 1.290527, 1.458984,
    1.664551, 1.929688, 2.27832, 2.831543, 3.65918, 5.257813, 8.373047,
];

/// By how much the level grows from one value to the next. The reference has the
/// logarithms (-0.2913818 to 0.04174805) and leaves the powers of 2 to the platform.
const RATES: [f64; 16] = [
    0.8171190545488451,
    0.8384807688211385,
    0.8910369101295166,
    0.9027234563787887,
    0.9111646615418433,
    0.9188681075562171,
    0.9254613209668122,
    0.9313135667522817,
    0.9366874559923358,
    0.9428898383913905,
    0.9494947510013205,
    0.9572387334544594,
    0.9693423040986602,
    0.983178246125972,
    1.0001269271156348,
    1.0293603018668411,
];

const FALLS: [f64; 8] = [
    0.03610229, 0.1260681, 0.2227478, 0.3338318, 0.466217, 0.6221313, 0.7989197, 0.9939575,
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mirrors_the_spectrum() {
        let mut s = [0.0; 256];
        s[..32]
            .iter_mut()
            .zip(1..)
            .for_each(|(v, n)| *v = f64::from(n));
        mirror(&mut s, 12, 14);
        assert_eq!(s[30..35], [31.0, 32.0, 32.0, 31.0, 30.0]);
        assert_eq!(s[47..49], [17.0, 0.0]);
    }

    #[test]
    fn noise_stays_the_same_from_run_to_run() {
        let mut n = Noise::new(0);
        assert_eq!(n.0, [3, 2, 1, 0]);
        // What the reference gives for two seeds.
        assert_eq!([(); 5].map(|_| n.next()), [3, 32, 102, 3, 102]);
        let mut n = Noise::new(54_321);
        assert_eq!(
            [(); 5].map(|_| n.next()),
            [41_481, 7473, 41_663, 7501, 61_528]
        );
    }

    #[test]
    fn a_value_from_another_mode_is_silence() {
        let mut e = Extension {
            mode: 3,
            values: [63, 0, 0, 0],
            noise: None,
        };
        let mut s = [1.0; 256];
        e.apply(20, &[10; 31], &mut s);
        assert_eq!((s[95], s[96], s[159], s[160]), (1.0, 0.0, 0.0, 1.0));
    }

    #[test]
    fn needs_a_fitting_number_of_units() {
        for units in [0, 4, 12, 21, 30] {
            let mut e = Extension::default();
            assert!(read(&mut Bits::new(&[0xff; 8]), true, units, &mut e, None).is_err());
            e.apply(units, &[10; 31], &mut [1.0; 256]);
        }
    }
}
