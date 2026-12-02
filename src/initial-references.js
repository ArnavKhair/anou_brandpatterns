/**
 * Initial reference scores: seed the taste profile's family weights and slider statistics.
 */
export const INITIAL_REFERENCES = [
  { id: "ref-01", family: "rosettes", complexity: 0.45, symmetry: 0.90, focus: 0.85, annotations: false, roughness: 0.15, lineBreaks: 0.05, strokeWeight: 1.4, weightVariation: 0.10, overshoot: 0.05 },
  { id: "ref-02", family: "rosettes", complexity: 0.60, symmetry: 0.95, focus: 0.90, annotations: true,  roughness: 0.20, lineBreaks: 0.00, strokeWeight: 1.2, weightVariation: 0.05, overshoot: 0.00 },
  { id: "ref-03", family: "rosettes", complexity: 0.35, symmetry: 0.80, focus: 0.75, annotations: false, roughness: 0.30, lineBreaks: 0.10, strokeWeight: 1.6, weightVariation: 0.20, overshoot: 0.10 },
  { id: "ref-04", family: "rosettes", complexity: 0.70, symmetry: 0.85, focus: 0.80, annotations: true,  roughness: 0.25, lineBreaks: 0.15, strokeWeight: 1.4, weightVariation: 0.15, overshoot: 0.05 },
  { id: "ref-05", family: "rosettes", complexity: 0.50, symmetry: 0.75, focus: 0.70, annotations: false, roughness: 0.10, lineBreaks: 0.00, strokeWeight: 1.0, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-06", family: "rosettes", complexity: 0.55, symmetry: 0.90, focus: 0.85, annotations: false, roughness: 0.18, lineBreaks: 0.08, strokeWeight: 1.5, weightVariation: 0.12, overshoot: 0.08 },

  { id: "ref-07", family: "wireframes", complexity: 0.50, symmetry: 0.85, focus: 0.90, annotations: true,  roughness: 0.22, lineBreaks: 0.05, strokeWeight: 1.4, weightVariation: 0.15, overshoot: 0.10 },
  { id: "ref-08", family: "wireframes", complexity: 0.65, symmetry: 0.90, focus: 0.80, annotations: true,  roughness: 0.28, lineBreaks: 0.10, strokeWeight: 1.6, weightVariation: 0.20, overshoot: 0.15 },
  { id: "ref-09", family: "wireframes", complexity: 0.40, symmetry: 0.80, focus: 0.85, annotations: false, roughness: 0.15, lineBreaks: 0.00, strokeWeight: 1.2, weightVariation: 0.05, overshoot: 0.00 },
  { id: "ref-10", family: "wireframes", complexity: 0.75, symmetry: 0.75, focus: 0.75, annotations: true,  roughness: 0.35, lineBreaks: 0.12, strokeWeight: 1.8, weightVariation: 0.25, overshoot: 0.20 },

  { id: "ref-11", family: "tangent_chains", complexity: 0.45, symmetry: 0.60, focus: 0.65, annotations: false, roughness: 0.20, lineBreaks: 0.08, strokeWeight: 1.4, weightVariation: 0.15, overshoot: 0.12 },
  { id: "ref-12", family: "tangent_chains", complexity: 0.60, symmetry: 0.70, focus: 0.70, annotations: true,  roughness: 0.25, lineBreaks: 0.12, strokeWeight: 1.5, weightVariation: 0.20, overshoot: 0.18 },
  { id: "ref-13", family: "tangent_chains", complexity: 0.35, symmetry: 0.50, focus: 0.55, annotations: false, roughness: 0.15, lineBreaks: 0.00, strokeWeight: 1.2, weightVariation: 0.10, overshoot: 0.05 },
  { id: "ref-14", family: "tangent_chains", complexity: 0.70, symmetry: 0.65, focus: 0.60, annotations: true,  roughness: 0.30, lineBreaks: 0.15, strokeWeight: 1.6, weightVariation: 0.25, overshoot: 0.22 },

  { id: "ref-15", family: "lobes", complexity: 0.50, symmetry: 0.85, focus: 0.80, annotations: false, roughness: 0.18, lineBreaks: 0.05, strokeWeight: 1.4, weightVariation: 0.15, overshoot: 0.05 },
  { id: "ref-16", family: "lobes", complexity: 0.65, symmetry: 0.90, focus: 0.85, annotations: true,  roughness: 0.22, lineBreaks: 0.08, strokeWeight: 1.6, weightVariation: 0.20, overshoot: 0.10 },
  { id: "ref-17", family: "lobes", complexity: 0.40, symmetry: 0.75, focus: 0.70, annotations: false, roughness: 0.12, lineBreaks: 0.00, strokeWeight: 1.2, weightVariation: 0.05, overshoot: 0.00 },

  { id: "ref-18", family: "field_lines", complexity: 0.55, symmetry: 0.80, focus: 0.75, annotations: true,  roughness: 0.25, lineBreaks: 0.10, strokeWeight: 1.4, weightVariation: 0.18, overshoot: 0.12 },
  { id: "ref-19", family: "field_lines", complexity: 0.70, symmetry: 0.85, focus: 0.80, annotations: true,  roughness: 0.30, lineBreaks: 0.15, strokeWeight: 1.6, weightVariation: 0.22, overshoot: 0.18 },
  { id: "ref-20", family: "field_lines", complexity: 0.40, symmetry: 0.70, focus: 0.65, annotations: false, roughness: 0.15, lineBreaks: 0.00, strokeWeight: 1.2, weightVariation: 0.10, overshoot: 0.05 },

  { id: "ref-21", family: "orbit_systems", complexity: 0.50, symmetry: 0.40, focus: 0.70, annotations: true,  roughness: 0.22, lineBreaks: 0.08, strokeWeight: 1.4, weightVariation: 0.15, overshoot: 0.10 },
  { id: "ref-22", family: "orbit_systems", complexity: 0.65, symmetry: 0.35, focus: 0.60, annotations: false, roughness: 0.18, lineBreaks: 0.05, strokeWeight: 1.3, weightVariation: 0.12, overshoot: 0.08 },
  { id: "ref-23", family: "orbit_systems", complexity: 0.35, symmetry: 0.50, focus: 0.75, annotations: true,  roughness: 0.28, lineBreaks: 0.12, strokeWeight: 1.6, weightVariation: 0.20, overshoot: 0.15 },

  { id: "ref-24", family: "particle_bursts", complexity: 0.60, symmetry: 0.45, focus: 0.85, annotations: true,  roughness: 0.28, lineBreaks: 0.12, strokeWeight: 1.5, weightVariation: 0.18, overshoot: 0.15 },
  { id: "ref-25", family: "particle_bursts", complexity: 0.45, symmetry: 0.30, focus: 0.70, annotations: false, roughness: 0.20, lineBreaks: 0.05, strokeWeight: 1.3, weightVariation: 0.10, overshoot: 0.08 },

  { id: "ref-26", family: "spirals", complexity: 0.70, symmetry: 0.85, focus: 0.80, annotations: true,  roughness: 0.04, lineBreaks: 0.00, strokeWeight: 1.2, weightVariation: 0.10, overshoot: 0.05 },
  { id: "ref-27", family: "spirals", complexity: 0.85, symmetry: 0.60, focus: 0.65, annotations: false, roughness: 0.02, lineBreaks: 0.00, strokeWeight: 0.8, weightVariation: 0.25, overshoot: 0.00 },
  { id: "ref-28", family: "spirals", complexity: 0.45, symmetry: 0.75, focus: 0.70, annotations: true,  roughness: 0.10, lineBreaks: 0.05, strokeWeight: 1.6, weightVariation: 0.12, overshoot: 0.12 },

  // Families added to match the Pre-Selected reference plates
  { id: "ref-29", family: "nested_circles", complexity: 0.55, symmetry: 0.80, focus: 0.50, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.3, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-30", family: "nested_circles", complexity: 0.75, symmetry: 0.60, focus: 0.40, annotations: true,  roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.1, weightVariation: 0.00, overshoot: 0.10 },
  { id: "ref-31", family: "nested_circles", complexity: 0.40, symmetry: 0.90, focus: 0.65, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.6, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-32", family: "dipole_loops", complexity: 0.60, symmetry: 0.85, focus: 0.55, annotations: true,  roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.2, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-33", family: "dipole_loops", complexity: 0.45, symmetry: 0.65, focus: 0.70, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.4, weightVariation: 0.00, overshoot: 0.15 },
  { id: "ref-34", family: "dipole_loops", complexity: 0.80, symmetry: 0.90, focus: 0.45, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 0.9, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-35", family: "stripe_fields", complexity: 0.55, symmetry: 0.85, focus: 0.40, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.0, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-36", family: "stripe_fields", complexity: 0.70, symmetry: 0.70, focus: 0.60, annotations: true,  roughness: 0.00, lineBreaks: 0.00, strokeWeight: 0.9, weightVariation: 0.00, overshoot: 0.20 },
  { id: "ref-37", family: "stripe_fields", complexity: 0.35, symmetry: 0.90, focus: 0.75, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.4, weightVariation: 0.00, overshoot: 0.00 },

  // Families added to match the Field Lines (Multipole RK4), Bowtie Caustic, Harmonic Rose,
  // Elliptical Stack and Orbit Emblem plates
  { id: "ref-38", family: "field_plates", complexity: 0.70, symmetry: 0.85, focus: 0.55, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.6, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-39", family: "field_plates", complexity: 0.55, symmetry: 0.90, focus: 0.70, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 2.2, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-40", family: "field_plates", complexity: 0.80, symmetry: 0.75, focus: 0.45, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.8, weightVariation: 0.00, overshoot: 0.10 },
  { id: "ref-41", family: "field_plates", complexity: 0.60, symmetry: 0.95, focus: 0.60, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.4, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-42", family: "caustics", complexity: 0.75, symmetry: 0.95, focus: 0.90, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.4, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-43", family: "caustics", complexity: 0.50, symmetry: 0.90, focus: 0.80, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.0, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-44", family: "harmonic_roses", complexity: 0.35, symmetry: 0.95, focus: 0.40, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.6, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-45", family: "harmonic_roses", complexity: 0.40, symmetry: 0.90, focus: 0.30, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.0, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-46", family: "harmonic_roses", complexity: 0.60, symmetry: 0.60, focus: 0.50, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 2.4, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-47", family: "stacked_ellipses", complexity: 0.45, symmetry: 0.95, focus: 0.55, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 3.0, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-48", family: "orbit_emblems", complexity: 0.65, symmetry: 0.60, focus: 0.40, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 0.9, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-49", family: "orbit_emblems", complexity: 0.45, symmetry: 0.80, focus: 0.50, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 2.4, weightVariation: 0.00, overshoot: 0.00 },
  { id: "ref-50", family: "orbit_emblems", complexity: 0.60, symmetry: 0.65, focus: 0.55, annotations: false, roughness: 0.00, lineBreaks: 0.00, strokeWeight: 2.6, weightVariation: 0.00, overshoot: 0.00 }
];
