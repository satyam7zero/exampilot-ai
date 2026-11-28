import type { Syllabus, Subject } from "./types";

/**
 * SAMPLE syllabus structure for demonstration only.
 * It has NOT been verified against any official AKTU document.
 * Students can edit it in Profile and Settings, or you can replace this file.
 */
type UnitSeed = [name: string, topics: string];

function subject(id: string, name: string, units: UnitSeed[]): Subject {
  return {
    id,
    name,
    origin: "sample",
    units: units.map(([unitName, topics], u) => ({
      id: `${id}-u${u + 1}`,
      name: `Unit ${u + 1}: ${unitName}`,
      topics: topics.split("|").map((t, i) => ({ id: `${id}-u${u + 1}-t${i + 1}`, name: t })),
    })),
  };
}

export const SAMPLE_SYLLABUS: Syllabus = {
  university: "AKTU",
  course: "B.Tech",
  semester: "1st Semester",
  subjects: [
    subject("maths1", "Engineering Mathematics I", [
      ["Matrices", "Rank of a matrix|Consistency of linear equations|Eigenvalues and eigenvectors|Cayley-Hamilton theorem|Diagonalization"],
      ["Differential Calculus I", "Successive differentiation|Leibnitz theorem|Partial differentiation|Euler's theorem for homogeneous functions|Curve tracing"],
      ["Differential Calculus II", "Taylor and Maclaurin series|Jacobians|Maxima and minima of two variables|Lagrange multipliers|Approximation and errors"],
      ["Multiple Integrals", "Double integrals|Change of order of integration|Triple integrals|Beta and Gamma functions|Area and volume applications"],
      ["Vector Calculus", "Gradient, divergence and curl|Directional derivative|Line, surface and volume integrals|Green's theorem|Gauss and Stokes theorems"],
    ]),
    subject("physics", "Applied Physics", [
      ["Quantum Mechanics", "Black body radiation|de Broglie hypothesis|Uncertainty principle|Schrodinger wave equation|Particle in a one-dimensional box"],
      ["Electromagnetic Theory", "Displacement current|Maxwell's equations|Electromagnetic waves in free space|Poynting theorem|Skin depth"],
      ["Wave Optics", "Interference in thin films|Newton's rings|Fraunhofer diffraction|Diffraction grating|Resolving power"],
      ["Fibre Optics and Lasers", "Total internal reflection|Numerical aperture|Optical fibre losses|Einstein coefficients|Ruby and He-Ne lasers"],
      ["Superconductivity and Nanomaterials", "Meissner effect|Type I and Type II superconductors|BCS theory basics|Properties of nanomaterials|Synthesis of nanomaterials"],
    ]),
    subject("chemistry", "Applied Chemistry", [
      ["Atomic and Molecular Structure", "Molecular orbital theory|Band theory of solids|Liquid crystals|Graphite and fullerene|Nanomaterials in chemistry"],
      ["Spectroscopic Techniques", "Beer-Lambert law|UV-Visible spectroscopy|Infrared spectroscopy|NMR spectroscopy|Applications of spectroscopy"],
      ["Electrochemistry", "Electrochemical cells|Nernst equation|Batteries and fuel cells|Corrosion mechanisms|Corrosion prevention"],
      ["Water Technology", "Hardness of water|EDTA titration|Lime-soda process|Ion exchange method|Boiler troubles"],
      ["Polymers and Fuels", "Polymerization mechanisms|Thermoplastics and thermosets|Conducting polymers|Calorific value|Proximate and ultimate analysis"],
    ]),
    subject("electrical", "Electrical Engineering", [
      ["DC Circuits", "Ohm's and Kirchhoff's laws|Mesh and nodal analysis|Superposition theorem|Thevenin and Norton theorems|Maximum power transfer"],
      ["AC Circuits", "RMS and average values|Phasor representation|Series RLC circuits|Resonance|Three-phase systems"],
      ["Transformers", "Magnetic circuits|Principle of transformer|EMF equation|Losses and efficiency|Auto-transformer"],
      ["Electrical Machines", "DC machines|Three-phase induction motor|Single-phase induction motor|Synchronous machines|Applications of motors"],
      ["Electrical Installations", "Switchgear and protection|Earthing|Wiring types|Batteries|Energy consumption calculation"],
    ]),
    subject("electronics", "Electronics Engineering", [
      ["Semiconductor Diodes", "PN junction|V-I characteristics|Rectifiers|Clippers and clampers|Zener diode regulator"],
      ["Bipolar Junction Transistors", "BJT construction and operation|CB, CE and CC configurations|Biasing circuits|Operating point|BJT as an amplifier"],
      ["Field Effect Transistors", "JFET characteristics|MOSFET types|FET biasing|MOSFET as a switch|Comparison of BJT and FET"],
      ["Operational Amplifiers", "Ideal op-amp|Inverting and non-inverting amplifiers|Summer and difference amplifiers|Integrator and differentiator|Virtual ground"],
      ["Digital Electronics and Instruments", "Number systems|Boolean algebra|Logic gates|Karnaugh maps|Digital multimeter and CRO"],
    ]),
    subject("mechanics", "Engineering Mechanics", [
      ["Force Systems and Equilibrium", "Resolution of forces|Moment and couple|Free body diagrams|Equations of equilibrium|Lami's theorem"],
      ["Friction", "Laws of friction|Angle of friction|Ladder friction|Wedge friction|Belt friction"],
      ["Beams and Trusses", "Types of beams and loads|Shear force diagrams|Bending moment diagrams|Method of joints|Method of sections"],
      ["Centroid and Moment of Inertia", "Centroid of composite areas|Parallel axis theorem|Perpendicular axis theorem|Moment of inertia of composite sections|Mass moment of inertia"],
      ["Kinematics and Kinetics", "Rectilinear motion|Curvilinear motion|D'Alembert's principle|Work and energy|Impulse and momentum"],
    ]),
    subject("pps", "Programming for Problem Solving", [
      ["Introduction to Programming", "Computer system components|Algorithms and flowcharts|Compilation process|Data types and variables|Operators and expressions"],
      ["Control Flow", "Conditional statements|Switch statement|Loops|Break and continue|Nested control structures"],
      ["Arrays and Functions", "One-dimensional arrays|Two-dimensional arrays|Functions and parameter passing|Recursion|Searching and sorting"],
      ["Pointers", "Pointer basics|Pointer arithmetic|Pointers and arrays|Dynamic memory allocation|Strings"],
      ["Structures and Files", "Structures|Unions|File handling|Preprocessor directives|Command line arguments"],
    ]),
    subject("environment", "Environment and Ecology", [
      ["Environment and Ecosystems", "Components of environment|Ecosystem structure|Energy flow|Food chains and food webs|Biogeochemical cycles"],
      ["Natural Resources", "Forest resources|Water resources|Mineral resources|Energy resources|Conservation of resources"],
      ["Environmental Pollution", "Air pollution|Water pollution|Soil pollution|Noise pollution|Solid waste management"],
      ["Global Environmental Issues", "Climate change|Greenhouse effect|Ozone layer depletion|Acid rain|Biodiversity loss"],
      ["Environmental Protection", "Sustainable development|Environmental laws in India|Environmental impact assessment|International agreements|Role of public awareness"],
    ]),
  ],
};
