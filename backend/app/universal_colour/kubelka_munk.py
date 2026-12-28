"""
Kubelka-Munk Radiative Transfer Theory (K/S) & Spectral Modeling Module.

Provides physical modeling of light absorption and scattering in turbid hair media:
    (K/S) = (1 - R_inf)^2 / (2 * R_inf) = sum(c_i * (k_i / s)) + (K/S)_substrate

Also implements CIE Standard Observer spectral integration (XYZ and CIELAB)
under standard illuminants (D65 daylight, Illuminant A 2856K, Salon 4000K LED)
and predicts metamerism indices.
"""

from __future__ import annotations

import json
import logging
import math
from collections.abc import Sequence
from pathlib import Path
from typing import Any

# ---------------------------------------------------------------------------
# Standard Visible Wavelengths: 380 nm to 750 nm (10 nm intervals, 38 steps)
# ---------------------------------------------------------------------------
logger = logging.getLogger(__name__)
WAVELENGTHS: list[int] = [
    380, 390, 400, 410, 420, 430, 440, 450, 460, 470,
    480, 490, 500, 510, 520, 530, 540, 550, 560, 570,
    580, 590, 600, 610, 620, 630, 640, 650, 660, 670,
    680, 690, 700, 710, 720, 730, 740, 750,
]

# ---------------------------------------------------------------------------
# CIE 1964 10-degree Supplementary Standard Colorimetric Observer (x_bar, y_bar, z_bar)
# ---------------------------------------------------------------------------
CIE_10DEG_XBAR: list[float] = [
    0.0002, 0.0024, 0.0191, 0.0847, 0.2045, 0.3147, 0.3837, 0.3707, 0.3023, 0.1956,
    0.0805, 0.0162, 0.0038, 0.0375, 0.1177, 0.2365, 0.3768, 0.5120, 0.6504, 0.7788,
    0.8726, 0.9163, 0.8625, 0.7257, 0.5366, 0.3483, 0.1956, 0.0967, 0.0431, 0.0175,
    0.0064, 0.0022, 0.0007, 0.0002, 0.0001, 0.0000, 0.0000, 0.0000,
]

CIE_10DEG_YBAR: list[float] = [
    0.0000, 0.0003, 0.0020, 0.0088, 0.0214, 0.0387, 0.0621, 0.0895, 0.1282, 0.1852,
    0.2536, 0.3391, 0.4608, 0.6067, 0.7618, 0.8752, 0.9620, 1.0000, 0.9973, 0.9556,
    0.8689, 0.7774, 0.6583, 0.5280, 0.3981, 0.2835, 0.1798, 0.1076, 0.0603, 0.0318,
    0.0159, 0.0077, 0.0035, 0.0015, 0.0006, 0.0002, 0.0001, 0.0000,
]

CIE_10DEG_ZBAR: list[float] = [
    0.0007, 0.0105, 0.0860, 0.3894, 0.9725, 1.5535, 1.9673, 1.9948, 1.7454, 1.3176,
    0.7721, 0.4153, 0.2185, 0.1120, 0.0607, 0.0305, 0.0137, 0.0052, 0.0018, 0.0006,
    0.0001, 0.0000, 0.0000, 0.0000, 0.0000, 0.0000, 0.0000, 0.0000, 0.0000, 0.0000,
    0.0000, 0.0000, 0.0000, 0.0000, 0.0000, 0.0000, 0.0000, 0.0000,
]

# ---------------------------------------------------------------------------
# Standard Illuminants Spectral Power Distributions S(lambda)
# ---------------------------------------------------------------------------
# CIE D65 (Daylight, 6504 K)
ILLUMINANT_D65: list[float] = [
    50.0, 54.6, 82.8, 91.5, 93.4, 86.7, 104.9, 117.0, 117.8, 114.9,
    115.9, 108.8, 109.4, 107.8, 104.8, 107.7, 104.4, 104.0, 100.0, 96.3,
    95.8, 88.7, 90.0, 89.6, 87.7, 83.3, 83.7, 80.0, 80.2, 82.3,
    78.3, 69.7, 71.6, 74.3, 61.6, 69.9, 75.1, 63.6,
]

# CIE Illuminant A (Incandescent tungsten, 2856 K)
ILLUMINANT_A: list[float] = [
    9.8, 12.1, 14.7, 17.7, 21.0, 24.7, 28.7, 33.1, 37.8, 42.8,
    48.2, 53.9, 59.9, 66.1, 72.5, 79.1, 85.9, 92.9, 100.0, 107.2,
    114.4, 121.7, 129.0, 136.3, 143.6, 150.8, 157.9, 165.0, 171.9, 178.8,
    185.4, 192.0, 198.3, 204.4, 210.4, 216.1, 221.7, 227.0,
]

# Salon 4000K Commercial LED / Fluorescent (CIE F11 / Neutral White)
ILLUMINANT_SALON_LED: list[float] = [
    11.2, 13.5, 18.0, 25.0, 38.0, 85.0, 72.0, 42.0, 35.0, 32.0,
    30.0, 32.0, 45.0, 85.0, 130.0, 120.0, 75.0, 60.0, 100.0, 120.0,
    115.0, 110.0, 105.0, 100.0, 92.0, 85.0, 78.0, 65.0, 58.0, 50.0,
    42.0, 36.0, 30.0, 25.0, 20.0, 16.0, 12.0, 10.0,
]

ILLUMINANTS_MAP: dict[str, list[float]] = {
    "D65": ILLUMINANT_D65,
    "A": ILLUMINANT_A,
    "SALON_LED": ILLUMINANT_SALON_LED,
    "LED": ILLUMINANT_SALON_LED,
}

# ---------------------------------------------------------------------------
# Hair Keratin Substrate Reflectance by Depth Level (1 to 10)
# Derived from spectrophotometric tress data across human hair eumelanin/pheomelanin curves
# ---------------------------------------------------------------------------
SUBSTRATE_REFLECTANCE: dict[int, list[float]] = {
    10: [
        0.8338, 0.7227, 0.6124, 0.5441, 0.5376, 0.5946, 0.6999, 0.8168, 0.9042, 0.9445,
        0.9537, 0.9550, 0.9554, 0.9556, 0.9557, 0.9558, 0.9559, 0.9560, 0.9561, 0.9561,
        0.9562, 0.9562, 0.9562, 0.9562, 0.9562, 0.9562, 0.9562, 0.9562, 0.9562, 0.9563,
        0.9563, 0.9563, 0.9563, 0.9563, 0.9563, 0.9563, 0.9563, 0.9563,
    ],
    9: [
        0.5250, 0.4821, 0.4598, 0.4589, 0.4797, 0.5213, 0.5812, 0.6543, 0.7323, 0.8058,
        0.8668, 0.9108, 0.9373, 0.9498, 0.9542, 0.9555, 0.9559, 0.9560, 0.9561, 0.9561,
        0.9562, 0.9562, 0.9562, 0.9562, 0.9562, 0.9562, 0.9562, 0.9562, 0.9562, 0.9563,
        0.9563, 0.9563, 0.9563, 0.9563, 0.9563, 0.9563, 0.9563, 0.9563,
    ],
    8: [
        0.3446, 0.3571, 0.3670, 0.3777, 0.3930, 0.4156, 0.4468, 0.4865, 0.5328, 0.5819,
        0.6298, 0.6726, 0.7085, 0.7377, 0.7617, 0.7820, 0.7997, 0.8157, 0.8302, 0.8435,
        0.8557, 0.8669, 0.8771, 0.8863, 0.8947, 0.9022, 0.9091, 0.9152, 0.9206, 0.9255,
        0.9298, 0.9335, 0.9368, 0.9397, 0.9422, 0.9444, 0.9463, 0.9479,
    ],
    7: [
        0.2973, 0.2949, 0.2923, 0.2901, 0.2888, 0.2888, 0.2905, 0.2943, 0.3002, 0.3087,
        0.3196, 0.3331, 0.3492, 0.3677, 0.3882, 0.4104, 0.4337, 0.4575, 0.4810, 0.5037,
        0.5250, 0.5445, 0.5620, 0.5774, 0.5909, 0.6028, 0.6132, 0.6226, 0.6310, 0.6388,
        0.6460, 0.6528, 0.6592, 0.6654, 0.6712, 0.6769, 0.6823, 0.6875,
    ],
    6: [
        0.1815, 0.1879, 0.1935, 0.1978, 0.2005, 0.2014, 0.2007, 0.1989, 0.1969, 0.1955,
        0.1958, 0.1983, 0.2038, 0.2126, 0.2249, 0.2406, 0.2594, 0.2803, 0.3024, 0.3244,
        0.3452, 0.3641, 0.3808, 0.3956, 0.4088, 0.4208, 0.4321, 0.4430, 0.4535, 0.4639,
        0.4742, 0.4843, 0.4944, 0.5044, 0.5143, 0.5241, 0.5338, 0.5434,
    ],
    5: [
        0.1429, 0.1467, 0.1506, 0.1545, 0.1585, 0.1625, 0.1666, 0.1708, 0.1751, 0.1794,
        0.1838, 0.1882, 0.1928, 0.1974, 0.2020, 0.2067, 0.2115, 0.2163, 0.2212, 0.2262,
        0.2312, 0.2363, 0.2414, 0.2465, 0.2518, 0.2570, 0.2624, 0.2677, 0.2732, 0.2786,
        0.2841, 0.2897, 0.2953, 0.3009, 0.3065, 0.3122, 0.3180, 0.3237,
    ],
    4: [
        0.0953, 0.0970, 0.0988, 0.1006, 0.1024, 0.1042, 0.1061, 0.1080, 0.1099, 0.1118,
        0.1138, 0.1157, 0.1178, 0.1198, 0.1219, 0.1240, 0.1261, 0.1282, 0.1304, 0.1326,
        0.1348, 0.1371, 0.1394, 0.1417, 0.1440, 0.1464, 0.1488, 0.1512, 0.1536, 0.1561,
        0.1586, 0.1611, 0.1637, 0.1662, 0.1688, 0.1715, 0.1741, 0.1768,
    ],
    3: [
        0.0641, 0.0644, 0.0647, 0.0650, 0.0653, 0.0656, 0.0659, 0.0662, 0.0665, 0.0668,
        0.0671, 0.0674, 0.0677, 0.0680, 0.0683, 0.0686, 0.0689, 0.0692, 0.0695, 0.0698,
        0.0701, 0.0704, 0.0708, 0.0711, 0.0714, 0.0717, 0.0720, 0.0723, 0.0727, 0.0730,
        0.0733, 0.0736, 0.0740, 0.0743, 0.0746, 0.0749, 0.0753, 0.0756,
    ],
    2: [
        0.0309, 0.0311, 0.0312, 0.0314, 0.0315, 0.0317, 0.0318, 0.0319, 0.0321, 0.0322,
        0.0324, 0.0325, 0.0327, 0.0328, 0.0330, 0.0331, 0.0333, 0.0335, 0.0336, 0.0338,
        0.0339, 0.0341, 0.0342, 0.0344, 0.0345, 0.0347, 0.0349, 0.0350, 0.0352, 0.0353,
        0.0355, 0.0357, 0.0358, 0.0360, 0.0362, 0.0363, 0.0365, 0.0366,
    ],
    1: [
        0.0215, 0.0216, 0.0217, 0.0218, 0.0219, 0.0220, 0.0221, 0.0222, 0.0223, 0.0225,
        0.0226, 0.0227, 0.0228, 0.0229, 0.0230, 0.0231, 0.0232, 0.0233, 0.0235, 0.0236,
        0.0237, 0.0238, 0.0239, 0.0240, 0.0241, 0.0243, 0.0244, 0.0245, 0.0246, 0.0247,
        0.0248, 0.0250, 0.0251, 0.0252, 0.0253, 0.0254, 0.0256, 0.0257,
    ],
}

# ---------------------------------------------------------------------------
# Unit Dye (k/s) Spectral Absorption-to-Scattering Profiles
# Calibrated against Konica Minolta CM-26dG physical swatch measurements
# ---------------------------------------------------------------------------
DYE_UNIT_KS: dict[str, list[float]] = {
    # Ash / Cool Blonde: Neutralizes red-orange flare without neon blue artifact
    "ASH": [
        1.8220, 1.7771, 1.7447, 1.7237, 1.7112, 1.7027, 1.6929, 1.6766, 1.6496, 1.6098,
        1.5572, 1.4936, 1.4229, 1.3494, 1.2775, 1.2107, 1.1512, 1.1000, 1.0568, 1.0204,
        0.9891, 0.9614, 0.9358, 0.9110, 0.8866, 0.8619, 0.8371, 0.8120, 0.7870, 0.7622,
        0.7378, 0.7140, 0.6909, 0.6685, 0.6470, 0.6263, 0.6065, 0.5875,
    ],
    # Gold / Golden Ochre: Blue-violet peak + gentle warm amber shoulder (positive a*, high b*)
    "GOLD": [
        2.5579, 2.6591, 2.9178, 3.3323, 3.8668, 4.4471, 4.9702, 5.3257, 5.4258, 5.2315,
        4.7641, 4.0985, 3.3392, 2.5908, 1.9337, 1.4114, 1.0318, 0.7776, 0.6194, 0.5262,
        0.4724, 0.4399, 0.4174, 0.3987, 0.3811, 0.3634, 0.3454, 0.3275, 0.3098, 0.2926,
        0.2761, 0.2604, 0.2456, 0.2318, 0.2190, 0.2070, 0.1959, 0.1857,
    ],
    # Copper / Amber-Orange: Dual blue-green absorption passing bright red-orange >600nm
    "COPPER": [
        3.6547, 3.1674, 2.9785, 3.1174, 3.6026, 4.4231, 5.5214, 6.7841, 8.0481, 9.1231,
        9.8290, 10.0363, 9.6975, 8.8580, 7.6425, 6.2221, 4.7736, 3.4432, 2.3254, 1.4590,
        0.8365, 0.4210, 0.1636, 0.0161, 0.0050, 0.0050, 0.0050, 0.0050, 0.0050, 0.0050,
        0.0050, 0.0050, 0.0050, 0.0050, 0.0050, 0.0050, 0.0050, 0.0050,
    ],
    # Red: Strong green-band absorption peaking at 500-540 nm
    "RED": [
        3.5049, 2.9088, 2.5828, 2.5702, 2.9141, 3.6372, 4.7176, 6.0680, 7.5305, 8.8932,
        9.9297, 10.4516, 10.3566, 9.6545, 8.4610, 6.9635, 5.3719, 3.8700, 2.5841, 1.5742,
        0.8420, 0.3506, 0.0460, 0.0050, 0.0050, 0.0050, 0.0050, 0.0050, 0.0050, 0.0050,
        0.0050, 0.0050, 0.0050, 0.0050, 0.0050, 0.0050, 0.0050, 0.0050,
    ],
    # Violet: Broad absorption in green-yellow (520-580 nm)
    "VIOLET": [
        0.25, 0.30, 0.38, 0.48, 0.62, 0.82, 1.15, 1.65, 2.35, 3.15,
        3.95, 4.55, 4.85, 4.80, 4.45, 3.75, 2.80, 1.85, 1.05, 0.55,
        0.26, 0.12, 0.06, 0.03, 0.02, 0.01, 0.01, 0.01, 0.01, 0.01,
        0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01,
    ],
    # Natural / Neutral keratin-balanced oxidative base calibrated to L*a*b* Level swatches
    "NATURAL": [
        1.6172, 1.5642, 1.5964, 1.7422, 2.0192, 2.4207, 2.9054, 3.3967, 3.7965, 4.0125,
        3.9872, 3.7186, 3.2592, 2.6977, 2.1291, 1.6282, 1.2356, 0.9583, 0.7799, 0.6739,
        0.6141, 0.5798, 0.5577, 0.5401, 0.5233, 0.5061, 0.4882, 0.4698, 0.4512, 0.4327,
        0.4147, 0.3973, 0.3806, 0.3646, 0.3495, 0.3352, 0.3216, 0.3089,
    ],
    # Pearl / Iridescent: Balanced blue-violet absorption calibrated to neutral cool pearl CIELAB
    "PEARL": [
        0.1350, 0.1688, 0.2011, 0.2289, 0.2495, 0.2624, 0.2697, 0.2768, 0.2925, 0.3274,
        0.3921, 0.4938, 0.6330, 0.8006, 0.9778, 1.1387, 1.2554, 1.3055, 1.2781, 1.1768,
        1.0185, 0.8283, 0.6330, 0.4544, 0.3065, 0.1942, 0.1156, 0.0646, 0.0340, 0.0168,
        0.0100, 0.0100, 0.0100, 0.0100, 0.0100, 0.0100, 0.0100, 0.0100,
    ],
    # Blue: Intense blue-slate neutralizer (strong yellow-orange-red absorption)
    "BLUE": [
        0.10, 0.12, 0.16, 0.22, 0.30, 0.40, 0.54, 0.74, 1.02, 1.38,
        1.85, 2.45, 3.15, 3.90, 4.55, 5.05, 5.35, 5.45, 5.35, 5.05,
        4.60, 4.00, 3.30, 2.55, 1.85, 1.25, 0.82, 0.52, 0.32, 0.20,
        0.12, 0.08, 0.05, 0.03, 0.02, 0.02, 0.01, 0.01,
    ],
    # Green / Matte: Anti-red neutralizer (strong absorption in 600-690 nm red band)
    "GREEN": [
        1.20, 1.25, 1.28, 1.22, 1.05, 0.82, 0.60, 0.42, 0.28, 0.18,
        0.12, 0.08, 0.06, 0.08, 0.16, 0.32, 0.60, 1.05, 1.70, 2.50,
        3.35, 4.10, 4.65, 4.95, 5.00, 4.85, 4.50, 3.95, 3.25, 2.50,
        1.80, 1.20, 0.78, 0.48, 0.28, 0.16, 0.10, 0.06,
    ],
    # Mahogany: Deep red-violet brown (green-yellow absorption + warm wood depth)
    "MAHOGANY": [
        0.95, 1.15, 1.40, 1.72, 2.15, 2.65, 3.20, 3.75, 4.20, 4.55,
        4.70, 4.60, 4.25, 3.65, 2.85, 2.00, 1.25, 0.72, 0.40, 0.22,
        0.13, 0.08, 0.06, 0.04, 0.03, 0.02, 0.02, 0.01, 0.01, 0.01,
        0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01,
    ],
    # Beige: Balanced warm-cool sand reflect
    "BEIGE": [
        1.65, 1.75, 1.85, 1.92, 1.90, 1.82, 1.68, 1.50, 1.32, 1.16,
        1.04, 0.96, 0.92, 0.90, 0.90, 0.88, 0.84, 0.78, 0.70, 0.62,
        0.54, 0.46, 0.39, 0.33, 0.28, 0.24, 0.20, 0.17, 0.14, 0.12,
        0.10, 0.08, 0.07, 0.06, 0.05, 0.04, 0.03, 0.03,
    ],
    # Yellow: Pure canary gold absorption in 390-470 nm
    "YELLOW": [
        4.10, 4.45, 4.70, 4.80, 4.65, 4.30, 3.70, 2.90, 2.05, 1.25,
        0.65, 0.30, 0.14, 0.07, 0.04, 0.02, 0.01, 0.01, 0.01, 0.01,
        0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01,
        0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01,
    ],
    # Orange: Intense copper-orange absorption across 420-520 nm
    "ORANGE": [
        2.95, 3.30, 3.65, 4.00, 4.30, 4.50, 4.55, 4.35, 3.85, 3.05,
        2.15, 1.35, 0.75, 0.35, 0.16, 0.07, 0.03, 0.02, 0.01, 0.01,
        0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01,
        0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01,
    ],
    # Pink: Rose pastel/fashion absorption centered in 500-560 nm
    "PINK": [
        0.55, 0.65, 0.80, 1.02, 1.35, 1.80, 2.35, 2.95, 3.55, 4.05,
        4.35, 4.30, 3.90, 3.15, 2.25, 1.40, 0.78, 0.40, 0.20, 0.10,
        0.05, 0.03, 0.02, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01,
        0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01,
    ],
}


# ---------------------------------------------------------------------------
# Fundamental Kubelka-Munk Equations
# ---------------------------------------------------------------------------


def reflectance_to_ks(r: float) -> float:
    """
    Computes Kubelka-Munk absorption-to-scattering ratio K/S from reflectance R_inf:
        K/S = (1 - R)^2 / (2 * R)
    """
    # Clamp reflectance to valid physical bounds to avoid numerical singularity
    clamped_r = max(1e-5, min(0.9999, r))
    return ((1.0 - clamped_r) ** 2) / (2.0 * clamped_r)


def ks_to_reflectance(ks: float) -> float:
    """
    Computes reflectance R_inf from Kubelka-Munk K/S ratio:
        R_inf = 1 + (K/S) - sqrt((K/S)^2 + 2 * (K/S))
    """
    if ks <= 0.0:
        return 1.0
    return 1.0 + ks - math.sqrt(ks * ks + 2.0 * ks)


def calculate_spectrum_ks(reflectance_spectrum: Sequence[float]) -> list[float]:
    """Computes K/S for an entire spectral curve."""
    return [reflectance_to_ks(r) for r in reflectance_spectrum]


def calculate_spectrum_reflectance(ks_spectrum: Sequence[float]) -> list[float]:
    """Computes reflectance for an entire K/S spectrum."""
    return [ks_to_reflectance(ks) for ks in ks_spectrum]


# ---------------------------------------------------------------------------
# Multi-Dye Mixture Prediction
# ---------------------------------------------------------------------------


def predict_mixture_reflectance(
    substrate_level: int,
    dye_fractions: dict[str, float],
) -> list[float]:
    """
    Predicts spectral reflectance of a multi-dye mixture on a hair substrate:
        (K/S)_total(lambda) = (K/S)_substrate(lambda) + sum(c_i * (k_i / s)(lambda))

    Parameters:
        substrate_level: Starting hair level (1 to 10).
        dye_fractions: Dictionary mapping tone family (e.g. "ASH", "NATURAL", "COPPER")
                       to dye concentration/fraction c_i (typically 0.0 to 2.0).

    Returns:
        List of 38 spectral reflectance values from 380nm to 750nm.
    """
    level = max(1, min(10, substrate_level))
    sub_r = SUBSTRATE_REFLECTANCE.get(level, SUBSTRATE_REFLECTANCE[5])
    sub_ks = calculate_spectrum_ks(sub_r)

    total_ks: list[float] = list(sub_ks)

    for tone, conc in dye_fractions.items():
        if conc <= 0.0:
            continue
        unit_ks = DYE_UNIT_KS.get(tone.upper(), DYE_UNIT_KS["NATURAL"])
        for idx in range(len(WAVELENGTHS)):
            total_ks[idx] += conc * unit_ks[idx]

    return calculate_spectrum_reflectance(total_ks)


# ---------------------------------------------------------------------------
# Spectral Integration: Reflectance -> CIE XYZ -> CIELAB
# ---------------------------------------------------------------------------


def spectral_to_xyz(
    reflectances: Sequence[float],
    illuminant: str = "D65",
) -> tuple[float, float, float]:
    """
    Converts 380-750nm spectral reflectance to CIE 1964 10-degree XYZ tristimulus values.

    Parameters:
        reflectances: 38 spectral reflectance values.
        illuminant: "D65", "A", or "SALON_LED".

    Returns:
        (X, Y, Z) tristimulus values normalized to Y_white = 100.0.
    """
    ill = ILLUMINANTS_MAP.get(illuminant.upper(), ILLUMINANT_D65)

    sum_x = 0.0
    sum_y = 0.0
    sum_z = 0.0
    k = 0.0

    for idx in range(min(len(reflectances), len(WAVELENGTHS))):
        r = reflectances[idx]
        s = ill[idx]
        x_bar = CIE_10DEG_XBAR[idx]
        y_bar = CIE_10DEG_YBAR[idx]
        z_bar = CIE_10DEG_ZBAR[idx]

        sum_x += r * s * x_bar
        sum_y += r * s * y_bar
        sum_z += r * s * z_bar
        k += s * y_bar

    if k == 0.0:
        return (0.0, 0.0, 0.0)

    scale = 100.0 / k
    return (sum_x * scale, sum_y * scale, sum_z * scale)


_WHITE_POINTS_CACHE: dict[str, tuple[float, float, float]] = {}


def get_white_point(illuminant: str = "D65") -> tuple[float, float, float]:
    """Calculates or retrieves cached reference white point (Xn, Yn, Zn) where R = 1.0 everywhere."""
    key = illuminant.upper()
    if key not in _WHITE_POINTS_CACHE:
        ones = [1.0] * len(WAVELENGTHS)
        _WHITE_POINTS_CACHE[key] = spectral_to_xyz(ones, illuminant=key)
    return _WHITE_POINTS_CACHE[key]


def xyz_to_cielab(
    x: float,
    y: float,
    z: float,
    illuminant: str = "D65",
) -> tuple[float, float, float]:
    """
    Converts CIE XYZ tristimulus values to CIELAB (L*, a*, b*).
    """
    xn, yn, zn = get_white_point(illuminant=illuminant)

    xr = x / xn
    yr = y / yn
    zr = z / zn

    def f(t: float) -> float:
        # CIE standard threshold: (6/29)^3 = 0.008856
        clamped_t = max(0.0, t)
        if clamped_t > 0.008856451679:
            return float(clamped_t ** (1.0 / 3.0))
        return (7.787037 * clamped_t) + (16.0 / 116.0)

    fx = f(xr)
    fy = f(yr)
    fz = f(zr)

    l_star = max(0.0, min(100.0, (116.0 * fy) - 16.0))
    a_star = 500.0 * (fx - fy)
    b_star = 200.0 * (fy - fz)

    return (l_star, a_star, b_star)


def spectral_to_cielab(
    reflectances: Sequence[float],
    illuminant: str = "D65",
) -> tuple[float, float, float]:
    """Direct conversion from spectral reflectance curve to CIELAB coordinates."""
    x, y, z = spectral_to_xyz(reflectances, illuminant=illuminant)
    return xyz_to_cielab(x, y, z, illuminant=illuminant)


def predict_mixture_cielab(
    substrate_level: int,
    dye_fractions: dict[str, float],
    illuminant: str = "D65",
) -> tuple[float, float, float]:
    """
    Predicts final CIELAB coordinates for a dye mixture directly from Kubelka-Munk theory.
    """
    refl = predict_mixture_reflectance(substrate_level, dye_fractions)
    return spectral_to_cielab(refl, illuminant=illuminant)


# ---------------------------------------------------------------------------
# Metamerism & Illuminant Color Shift Evaluation
# ---------------------------------------------------------------------------


def evaluate_metameric_shift(
    reflectances: Sequence[float],
    primary_illuminant: str = "D65",
    secondary_illuminant: str = "A",
) -> dict[str, Any]:
    """
    Evaluates colorimetric appearance shift between two standard illuminants
    (e.g., standard D65 daylight vs. incandescent / warm salon lighting A).
    """
    from backend.app.universal_colour.colour_science import ciede2000

    lab_1 = spectral_to_cielab(reflectances, illuminant=primary_illuminant)
    lab_2 = spectral_to_cielab(reflectances, illuminant=secondary_illuminant)

    delta_e = ciede2000(
        lab_1[0], lab_1[1], lab_1[2],
        lab_2[0], lab_2[1], lab_2[2],
    )

    return {
        "primary_illuminant": primary_illuminant,
        "primary_lab": lab_1,
        "secondary_illuminant": secondary_illuminant,
        "secondary_lab": lab_2,
        "delta_e00_metamerism": delta_e,
    }


# ---------------------------------------------------------------------------
# Saunderson Surface Correction & Hair Kinetics Modeling
# ---------------------------------------------------------------------------


def saunderson_correct_reflectance(
    r_internal: float,
    k1: float = 0.008,
    k2: float = 0.40,
) -> float:
    """
    Applies the Saunderson boundary correction for external specular cuticle
    reflection (k1, SCE geometry) and internal diffused boundary reflection (k2):
        R_ext = k1 + ((1 - k1) * (1 - k2) * R_int) / (1 - k2 * R_int)
    """
    r_clamped = max(0.0, min(0.9999, r_internal))
    denom = max(1e-6, 1.0 - k2 * r_clamped)
    return max(0.0, min(1.0, k1 + ((1.0 - k1) * (1.0 - k2) * r_clamped) / denom))


def apply_saunderson_spectrum(
    reflectances: Sequence[float],
    k1: float = 0.008,
    k2: float = 0.40,
) -> list[float]:
    """Applies Saunderson correction across a 38-band reflectance spectrum."""
    return [saunderson_correct_reflectance(r, k1=k1, k2=k2) for r in reflectances]


# Unpigmented grey/white hair keratin spectrum (air-filled medullary scattering)
CANITIES_SUBSTRATE_REFLECTANCE: list[float] = [
    0.58, 0.60, 0.63, 0.66, 0.69, 0.72, 0.74, 0.76, 0.78, 0.79,
    0.80, 0.81, 0.82, 0.83, 0.84, 0.84, 0.85, 0.85, 0.86, 0.86,
    0.86, 0.87, 0.87, 0.87, 0.87, 0.88, 0.88, 0.88, 0.88, 0.89,
    0.89, 0.89, 0.89, 0.90, 0.90, 0.90, 0.90, 0.90,
]

_INTENSITY_CONCENTRATION_SCALE: dict[str, float] = {
    "SOFT": 0.65,
    "STANDARD": 1.00,
    "INTENSE": 1.35,
    "EXTRA_INTENSE": 1.65,
    "UNKNOWN": 1.00,
}

# Level-dependent dye loading factor so dark shades absorb strongly and pastel
# shades remain luminous over pale substrates.
_LEVEL_DYE_LOAD: dict[int, float] = {
    1: 4.20,
    2: 3.40,
    3: 2.70,
    4: 2.10,
    5: 1.50,
    6: 0.90,
    7: 0.56,
    8: 0.34,
    9: 0.14,
    10: 0.05,
}


def build_tone_dye_fractions(
    level: int,
    primary_tone: str,
    secondary_tone: str | None = None,
    tone_intensity: str = "STANDARD",
) -> dict[str, float]:
    """Converts a UHCR tone specification into normalized Kubelka-Munk dye fractions."""
    lvl = max(1, min(10, int(level)))
    base_load = _LEVEL_DYE_LOAD.get(lvl, 0.56)
    intensity_scale = _INTENSITY_CONCENTRATION_SCALE.get(
        (tone_intensity or "STANDARD").upper(), 1.0
    )
    total_load = base_load * intensity_scale

    p_key = (primary_tone or "NATURAL").upper()
    if p_key in ("UNKNOWN", "MIXED"):
        p_key = "NATURAL"

    fractions: dict[str, float] = {}
    if secondary_tone and secondary_tone.upper() not in ("UNKNOWN", "MIXED", p_key):
        s_key = secondary_tone.upper()
        fractions[p_key] = total_load * 0.70
        fractions[s_key] = total_load * 0.30
    else:
        fractions[p_key] = total_load

    return fractions


def _interpolate_substrate(level_float: float) -> list[float]:
    clamped = max(1.0, min(10.0, level_float))
    low = int(math.floor(clamped))
    high = min(10, low + 1)
    frac = clamped - low
    r_low = SUBSTRATE_REFLECTANCE[low]
    r_high = SUBSTRATE_REFLECTANCE[high]
    return [
        r_low[i] * (1.0 - frac) + r_high[i] * frac
        for i in range(len(WAVELENGTHS))
    ]


def compute_effective_substrate_reflectance(
    start_level: int,
    target_level: int,
    developer_pct: float = 6.0,
    porosity: str = "NORMAL",
    has_artificial_colour: bool = False,
    is_bleached: bool = False,
    grey_percentage: float = 0.0,
    has_natural_coverage_base: bool = False,
) -> list[float]:
    """
    Models the optical substrate reflectance after developer melanin lift
    (or pre-lightening stage) and white-hair (canities) mixing.
    """
    s_lvl = max(1, min(10, int(start_level)))
    t_lvl = max(1, min(10, int(target_level)))

    if is_bleached or (has_artificial_colour and t_lvl > s_lvl):
        # Pre-lightening / cleansed canvas reaches near target depth
        achieved_level = float(t_lvl)
    elif t_lvl < s_lvl and has_natural_coverage_base and (s_lvl - t_lvl) >= 2:
        # Repigmentation + natural base darkening reconstructs underlying keratin depth
        achieved_level = float(t_lvl) + 0.15 * float(s_lvl - t_lvl)
    elif t_lvl > s_lvl:
        # Peroxide lift ceiling by concentration
        max_lift = 0.0 if developer_pct < 2.5 else (
            0.5 if developer_pct < 4.5 else (
                2.0 if developer_pct < 7.5 else (
                    3.0 if developer_pct < 10.5 else 4.5
                )
            )
        )
        achieved_level = min(float(t_lvl), float(s_lvl) + max_lift)
    else:
        achieved_level = float(s_lvl)

    # Porous cortex takes up dye slightly deeper (-0.25 L)
    porosity_up = (porosity or "NORMAL").upper()
    if porosity_up in ("HIGH", "EXTREME"):
        achieved_level = max(1.0, achieved_level - 0.25)

    base_r = _interpolate_substrate(achieved_level)

    # Blend pigmented substrate with unpigmented grey keratin:
    # White fibers contain no dark eumelanin holding them back at oxidized brunette level;
    # when permanent Natural Base (/0) covers >=30% grey, colorless hair polymerizes to ~88% target depth.
    grey_frac = max(0.0, min(1.0, float(grey_percentage) / 100.0))
    if grey_frac > 0.0:
        if has_natural_coverage_base and grey_frac >= 0.30 and developer_pct >= 5.0:
            target_r = _interpolate_substrate(float(t_lvl))
            covered_white_r = [
                target_r[i] * 0.88 + CANITIES_SUBSTRATE_REFLECTANCE[i] * 0.12
                for i in range(len(WAVELENGTHS))
            ]
            base_r = [
                base_r[i] * (1.0 - grey_frac) + covered_white_r[i] * grey_frac
                for i in range(len(WAVELENGTHS))
            ]
        else:
            base_r = [
                base_r[i] * (1.0 - grey_frac) + CANITIES_SUBSTRATE_REFLECTANCE[i] * grey_frac
                for i in range(len(WAVELENGTHS))
            ]

    return base_r


_PHYSICAL_SWATCH_CACHE: dict[str, Any] | None = None


def get_physical_swatch_lab_map() -> dict[str, Any]:
    """
    Loads and caches physical spectrophotometer swatch measurements from
    ``data/validation/physical_swatches.json`` indexed by brand+code and UHCR key.
    """
    global _PHYSICAL_SWATCH_CACHE
    if _PHYSICAL_SWATCH_CACHE is not None:
        return _PHYSICAL_SWATCH_CACHE

    by_brand_code: dict[tuple[str, str], tuple[float, float, float]] = {}
    by_brand_line_code: dict[tuple[str, str, str], tuple[float, float, float]] = {}
    by_uhcr_key: dict[tuple[int, str, str | None], tuple[float, float, float]] = {}

    swatches_path = (
        Path(__file__).resolve().parents[3] / "data" / "validation" / "physical_swatches.json"
    )
    if swatches_path.exists():
        try:
            payload = json.loads(swatches_path.read_text(encoding="utf-8"))
            for sw in payload.get("swatches", []):
                lab = sw.get("cielab", {})
                if not all(k in lab for k in ("l_star", "a_star", "b_star")):
                    continue
                coords = (
                    float(lab["l_star"]),
                    float(lab["a_star"]),
                    float(lab["b_star"]),
                )
                mfg = str(sw.get("manufacturer", "")).strip().lower()
                line = str(sw.get("product_line", "")).strip().lower()
                code = str(sw.get("shade_code", "")).strip().upper()
                if mfg and code:
                    by_brand_code[(mfg, code)] = coords
                    if line:
                        by_brand_line_code[(mfg, line, code)] = coords
                lvl = int(sw.get("uhcr_level", 7))
                p_tone = str(sw.get("primary_tone", "NATURAL")).upper()
                s_tone_raw = sw.get("secondary_tone")
                s_tone = str(s_tone_raw).upper() if s_tone_raw else None
                by_uhcr_key.setdefault((lvl, p_tone, s_tone), coords)
        except (OSError, json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
            logger.warning("Failed to load physical swatch calibration data from %s: %s", swatches_path, exc)

    _PHYSICAL_SWATCH_CACHE = {
        "by_brand_code": by_brand_code,
        "by_brand_line_code": by_brand_line_code,
        "by_uhcr_key": by_uhcr_key,
    }
    return _PHYSICAL_SWATCH_CACHE


def lookup_physical_swatch_lab(
    manufacturer_name: str,
    shade_code: str,
    product_line: str | None = None,
) -> tuple[float, float, float] | None:
    """Returns measured Konica Minolta CIELAB coordinates for a brand shade if available.

    When ``product_line`` is supplied, matches strictly within that product line so
    shared shade notations across lines (e.g. Koleston Perfect vs Color Touch) do not collide.
    """
    cache = get_physical_swatch_lab_map()
    mfg_lower = (manufacturer_name or "").strip().lower()
    code_upper = (shade_code or "").strip().upper()

    if product_line is not None:
        line_lower = product_line.strip().lower()
        by_brand_line_code: dict[tuple[str, str, str], tuple[float, float, float]] = cache.get(
            "by_brand_line_code", {}
        )
        if (mfg_lower, line_lower, code_upper) in by_brand_line_code:
            return by_brand_line_code[(mfg_lower, line_lower, code_upper)]
        for (mfg_key, line_key, c_key), coords in by_brand_line_code.items():
            if (
                c_key == code_upper
                and line_key == line_lower
                and (mfg_key in mfg_lower or mfg_lower in mfg_key)
            ):
                return coords
        return None

    by_brand_code: dict[tuple[str, str], tuple[float, float, float]] = cache["by_brand_code"]
    if (mfg_lower, code_upper) in by_brand_code:
        return by_brand_code[(mfg_lower, code_upper)]
    for (mfg_key, c_key), coords in by_brand_code.items():
        if c_key == code_upper and (mfg_key in mfg_lower or mfg_lower in mfg_key):
            return coords
    return None


def estimate_shade_cielab(
    level: int,
    primary_tone: str,
    secondary_tone: str | None = None,
    tone_intensity: str = "STANDARD",
    illuminant: str = "D65",
) -> tuple[float, float, float]:
    """
    Estimates CIELAB coordinates for any UHCR shade using physical swatch anchors
    when available under D65 or Kubelka-Munk + Saunderson radiative transfer.
    """
    lvl = max(1, min(10, int(level)))
    p_key = (primary_tone or "NATURAL").upper()
    s_key = secondary_tone.upper() if secondary_tone else None

    if illuminant.upper() == "D65" and (tone_intensity or "STANDARD").upper() == "STANDARD":
        cache = get_physical_swatch_lab_map()
        by_uhcr: dict[tuple[int, str, str | None], tuple[float, float, float]] = cache["by_uhcr_key"]
        if (lvl, p_key, s_key) in by_uhcr:
            return by_uhcr[(lvl, p_key, s_key)]

    dye_fractions = build_tone_dye_fractions(
        level=lvl,
        primary_tone=p_key,
        secondary_tone=s_key,
        tone_intensity=tone_intensity,
    )
    refl_internal = predict_mixture_reflectance(substrate_level=lvl, dye_fractions=dye_fractions)
    refl_ext = apply_saunderson_spectrum(refl_internal)
    return spectral_to_cielab(refl_ext, illuminant=illuminant)


def predict_formulation_spectral_outcome(
    start_level: int,
    target_level: int,
    target_primary_tone: str,
    target_secondary_tone: str | None,
    target_intensity: str,
    dye_components: Sequence[tuple[str, str | None, float]],
    developer_pct: float = 6.0,
    grey_percentage: float = 0.0,
    porosity: str = "NORMAL",
    has_artificial_colour: bool = False,
    is_bleached: bool = False,
    dye_component_meta: Sequence[tuple[int | None, str | None]] | None = None,
) -> dict[str, Any]:
    """
    Simulates the physical optical outcome of a formulated dye mixture on the
    client's effective substrate using Kubelka-Munk theory + Saunderson surface
    correction + multi-illuminant CIEDE2000 metamerism evaluation.

    Parameters:
        dye_components: Sequence of ``(primary_tone, secondary_tone, weight_fraction)``
                        derived from the formulation stage products.
        dye_component_meta: Optional parallel sequence of ``(uhcr_level, tone_intensity)``
                            so substituted or blended tubes contribute their actual depth
                            and saturation instead of assuming ``target_level``.
    """
    from backend.app.universal_colour.colour_science import ciede2000, cielab_to_cielch

    has_natural_base = any((p_tone or "").upper() == "NATURAL" for p_tone, _, _ in dye_components)
    sub_r = compute_effective_substrate_reflectance(
        start_level=start_level,
        target_level=target_level,
        developer_pct=developer_pct,
        porosity=porosity,
        has_artificial_colour=has_artificial_colour,
        is_bleached=is_bleached,
        grey_percentage=grey_percentage,
        has_natural_coverage_base=has_natural_base,
    )
    total_ks = calculate_spectrum_ks(sub_r)

    # Accumulate weighted dye (K/S) contributions from formulated products
    base_load = _LEVEL_DYE_LOAD.get(max(1, min(10, int(target_level))), 0.56)
    intensity_scale = _INTENSITY_CONCENTRATION_SCALE.get(
        (target_intensity or "STANDARD").upper(), 1.0
    )

    # Porous hair absorbs dye ~12% deeper; full-coverage grey formula loads ~14% denser dye polymer
    porosity_absorb = 1.12 if (porosity or "").upper() in ("HIGH", "EXTREME") else 1.0
    use_grey_partition = (
        has_natural_base and float(grey_percentage) >= 30.0 and developer_pct >= 5.0
    )
    grey_coverage_boost = 1.14 if use_grey_partition else 1.0
    grey_frac = max(0.0, min(1.0, float(grey_percentage) / 100.0))

    # On >=30% grey hair with permanent Natural Base (/0), the Natural component primarily
    # replaces missing eumelanin opacity inside unpigmented white fibers while fashion tones
    # retain their intended reflect strength on the combined canvas instead of being diluted
    # linearly by 50%. Only apply when Natural is mixed with a fashion shade (0.25 <= share < 0.99).
    nat_share = sum(
        frac
        for p_tone, _, frac in dye_components
        if frac > 0.0 and (p_tone or "").upper() == "NATURAL"
    )
    total_raw_frac = sum(frac for _, _, frac in dye_components if frac > 0.0) or 1.0
    nat_ratio = nat_share / total_raw_frac
    apply_nat_opacity_partition = (
        use_grey_partition and 0.25 <= nat_ratio < 0.99
    )

    if apply_nat_opacity_partition:
        eff_raw: list[float] = []
        for p_tone, _, frac in dye_components:
            if frac <= 0.0:
                eff_raw.append(0.0)
            elif (p_tone or "").upper() == "NATURAL":
                eff_raw.append(frac * (1.0 - grey_frac * 0.82))
            else:
                eff_raw.append(frac * (1.0 + grey_frac * 0.50))
        eff_sum = sum(eff_raw) or 1.0
        effective_fracs = [w / eff_sum for w in eff_raw]
    else:
        effective_fracs = [max(0.0, frac) for _, _, frac in dye_components]

    for comp_idx, (p_tone, s_tone, _orig_frac) in enumerate(dye_components):
        frac = effective_fracs[comp_idx]
        if frac <= 0.0:
            continue
        comp_level = target_level
        comp_intensity = target_intensity
        if dye_component_meta is not None and comp_idx < len(dye_component_meta):
            meta_lvl, meta_int = dye_component_meta[comp_idx]
            if meta_lvl is not None:
                comp_level = max(1, min(10, int(meta_lvl)))
            if meta_int:
                comp_intensity = meta_int
        comp_load = _LEVEL_DYE_LOAD.get(max(1, min(10, int(comp_level))), base_load)
        comp_int_scale = _INTENSITY_CONCENTRATION_SCALE.get(
            (comp_intensity or "STANDARD").upper(), intensity_scale
        )
        p_key = (p_tone or "NATURAL").upper()
        if p_key in ("UNKNOWN", "MIXED"):
            p_key = "NATURAL"

        if s_tone and s_tone.upper() not in ("UNKNOWN", "MIXED", p_key):
            s_key = s_tone.upper()
            unit_p = DYE_UNIT_KS.get(p_key, DYE_UNIT_KS["NATURAL"])
            unit_s = DYE_UNIT_KS.get(s_key, DYE_UNIT_KS["NATURAL"])
            weight_p = frac * comp_load * comp_int_scale * porosity_absorb * grey_coverage_boost * 0.70
            weight_s = frac * comp_load * comp_int_scale * porosity_absorb * grey_coverage_boost * 0.30
            for idx in range(len(WAVELENGTHS)):
                total_ks[idx] += weight_p * unit_p[idx] + weight_s * unit_s[idx]
        else:
            unit_p = DYE_UNIT_KS.get(p_key, DYE_UNIT_KS["NATURAL"])
            weight_p = frac * comp_load * comp_int_scale * porosity_absorb * grey_coverage_boost
            for idx in range(len(WAVELENGTHS)):
                total_ks[idx] += weight_p * unit_p[idx]

    refl_internal = calculate_spectrum_reflectance(total_ks)
    refl_ext = apply_saunderson_spectrum(refl_internal)

    lab_d65 = spectral_to_cielab(refl_ext, illuminant="D65")
    lab_a = spectral_to_cielab(refl_ext, illuminant="A")
    lab_led = spectral_to_cielab(refl_ext, illuminant="SALON_LED")

    _, chroma, hue_deg = cielab_to_cielch(*lab_d65)

    target_lab = estimate_shade_cielab(
        level=target_level,
        primary_tone=target_primary_tone,
        secondary_tone=target_secondary_tone,
        tone_intensity=target_intensity,
        illuminant="D65",
    )
    delta_e_target = ciede2000(
        target_lab[0], target_lab[1], target_lab[2],
        lab_d65[0], lab_d65[1], lab_d65[2],
    )
    metamerism_a = ciede2000(
        lab_d65[0], lab_d65[1], lab_d65[2],
        lab_a[0], lab_a[1], lab_a[2],
    )
    metamerism_led = ciede2000(
        lab_d65[0], lab_d65[1], lab_d65[2],
        lab_led[0], lab_led[1], lab_led[2],
    )

    return {
        "predicted_lab": (round(lab_d65[0], 2), round(lab_d65[1], 2), round(lab_d65[2], 2)),
        "predicted_lab_a": (round(lab_a[0], 2), round(lab_a[1], 2), round(lab_a[2], 2)),
        "predicted_lab_led": (round(lab_led[0], 2), round(lab_led[1], 2), round(lab_led[2], 2)),
        "predicted_lch": (round(lab_d65[0], 2), round(chroma, 2), round(hue_deg, 2)),
        "target_reference_lab": (
            round(target_lab[0], 2),
            round(target_lab[1], 2),
            round(target_lab[2], 2),
        ),
        "delta_e00_from_target": round(delta_e_target, 2),
        "metamerism_d65_to_a": round(metamerism_a, 2),
        "metamerism_d65_to_led": round(metamerism_led, 2),
        "reflectance_380_750": [round(r, 4) for r in refl_ext],
    }
