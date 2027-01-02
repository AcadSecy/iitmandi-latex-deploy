import type { FormulaText } from '../formula'

const r = String.raw
const FIELDS = r`$f$ is a scalar field and $\mathbf{A}$ a vector field`

export const vectorCalculus: FormulaText[] = [
  {
    id: 'gradient',
    name: 'Gradient',
    tex: r`\nabla f = \frac{\partial f}{\partial x}\,\hat{\mathbf{x}} + \frac{\partial f}{\partial y}\,\hat{\mathbf{y}} + \frac{\partial f}{\partial z}\,\hat{\mathbf{z}}`,
    where: r`$\hat{\mathbf{x}}$, $\hat{\mathbf{y}}$ and $\hat{\mathbf{z}}$ are the unit vectors`,
    words: 'grad, del, nabla',
  },
  {
    id: 'divergence',
    name: 'Divergence',
    tex: r`\nabla \cdot \mathbf{A} = \frac{\partial A_x}{\partial x} + \frac{\partial A_y}{\partial y} + \frac{\partial A_z}{\partial z}`,
    where: r`$A_x$, $A_y$ and $A_z$ are the components of the vector field $\mathbf{A}$`,
    words: 'div, del, nabla',
  },
  {
    id: 'curl',
    name: 'Curl',
    tex: r`\nabla \times \mathbf{A} = \begin{vmatrix} \hat{\mathbf{x}} & \hat{\mathbf{y}} & \hat{\mathbf{z}} \\
\partial/\partial x & \partial/\partial y & \partial/\partial z \\
A_x & A_y & A_z \end{vmatrix}`,
    where: r`$A_x$, $A_y$ and $A_z$ are the components of the vector field $\mathbf{A}$`,
    words: 'rot, rotation, del, nabla',
  },
  {
    id: 'laplacian',
    name: 'Laplacian',
    tex: r`\nabla^2 f = \frac{\partial^2 f}{\partial x^2} + \frac{\partial^2 f}{\partial y^2} + \frac{\partial^2 f}{\partial z^2}`,
    where: r`$f$ is a scalar field in Cartesian coordinates`,
    words: 'laplace operator, del squared, nabla',
  },
  {
    id: 'laplacian-cylindrical',
    name: 'Laplacian in cylindrical coordinates',
    tex: r`\nabla^2 f = \frac{1}{\rho}\frac{\partial}{\partial \rho}\left(\rho\,\frac{\partial f}{\partial \rho}\right) + \frac{1}{\rho^2}\frac{\partial^2 f}{\partial \varphi^2} + \frac{\partial^2 f}{\partial z^2}`,
    where: r`$\rho$ is the distance from the axis and $\varphi$ the angle about it`,
    holds: r`for $\rho > 0$`,
    words: 'polar, laplace operator',
  },
  {
    id: 'laplacian-spherical',
    name: 'Laplacian in spherical coordinates',
    tex: r`\begin{aligned}
\nabla^2 f ={}& \frac{1}{r^2}\frac{\partial}{\partial r}\left(r^2\,\frac{\partial f}{\partial r}\right)
+ \frac{1}{r^2 \sin\theta}\frac{\partial}{\partial \theta}\left(\sin\theta\,\frac{\partial f}{\partial \theta}\right) \\
& + \frac{1}{r^2 \sin^2\theta}\frac{\partial^2 f}{\partial \varphi^2}
\end{aligned}`,
    where: r`$r$ is the distance from the origin, $\theta$ the angle from the $z$ axis and $\varphi$ the angle about it`,
    holds: r`for $r > 0$ and $0 < \theta < \pi$`,
    words: 'polar, laplace operator',
  },
  {
    id: 'directional-derivative',
    name: 'Directional derivative',
    tex: r`D_{\mathbf{u}} f = \nabla f \cdot \mathbf{u}`,
    where: r`$\mathbf{u}$ is a unit vector in the chosen direction`,
    words: 'slope, steepest',
  },
  {
    id: 'cross-product',
    name: 'Cross product',
    tex: r`\mathbf{a} \times \mathbf{b} = (a_2 b_3 - a_3 b_2,\; a_3 b_1 - a_1 b_3,\; a_1 b_2 - a_2 b_1)`,
    where: r`$|\mathbf{a} \times \mathbf{b}| = |\mathbf{a}|\,|\mathbf{b}|\sin\theta$ with the angle $\theta$ between the vectors`,
    words: 'vector product, perpendicular',
  },
  {
    id: 'scalar-triple-product',
    name: 'Scalar triple product',
    tex: r`\mathbf{a} \cdot (\mathbf{b} \times \mathbf{c}) = \mathbf{b} \cdot (\mathbf{c} \times \mathbf{a}) = \mathbf{c} \cdot (\mathbf{a} \times \mathbf{b})`,
    where: r`its absolute value is the volume of the box with the edges $\mathbf{a}$, $\mathbf{b}$ and $\mathbf{c}$`,
    words: 'parallelepiped, box product, volume',
  },
  {
    id: 'vector-triple-product',
    name: 'Vector triple product',
    tex: r`\mathbf{a} \times (\mathbf{b} \times \mathbf{c}) = \mathbf{b}\,(\mathbf{a} \cdot \mathbf{c}) - \mathbf{c}\,(\mathbf{a} \cdot \mathbf{b})`,
    where: r`$\mathbf{a}$, $\mathbf{b}$ and $\mathbf{c}$ are vectors in space`,
    words: 'bac cab rule',
  },
  {
    id: 'gauss-theorem',
    name: 'Divergence theorem',
    tex: r`\int_V (\nabla \cdot \mathbf{A})\,dV = \oint_S \mathbf{A} \cdot d\mathbf{S}`,
    where: r`the closed surface $S$ bounds the volume $V$ and $d\mathbf{S}$ points outwards`,
    words: 'gauss theorem, flux, gauss ostrogradsky',
  },
  {
    id: 'stokes-theorem',
    name: 'Stokes theorem',
    tex: r`\int_S (\nabla \times \mathbf{A}) \cdot d\mathbf{S} = \oint_C \mathbf{A} \cdot d\mathbf{r}`,
    where: r`the closed curve $C$ bounds the surface $S$, and their directions follow the right hand rule`,
    words: 'circulation, curl, line integral',
  },
  {
    id: 'green-theorem',
    name: 'Green theorem',
    tex: r`\oint_C (P\,dx + Q\,dy) = \iint_D \left(\frac{\partial Q}{\partial x} - \frac{\partial P}{\partial y}\right) dx\,dy`,
    where: r`the closed curve $C$ goes anticlockwise around the region $D$`,
    words: 'line integral, area, plane',
  },
  {
    id: 'gradient-theorem',
    name: 'Line integral of a gradient',
    tex: r`\int_{\mathbf{a}}^{\mathbf{b}} \nabla f \cdot d\mathbf{r} = f(\mathbf{b}) - f(\mathbf{a})`,
    where: r`the result does not depend on the path from $\mathbf{a}$ to $\mathbf{b}$`,
    words: 'gradient theorem, conservative field, potential',
  },
  {
    id: 'curl-of-gradient',
    name: 'Curl of a gradient and divergence of a curl',
    tex: r`\nabla \times (\nabla f) = \mathbf{0}, \qquad \nabla \cdot (\nabla \times \mathbf{A}) = 0`,
    where: FIELDS,
    holds: r`when the second derivatives are continuous`,
    words: 'identity, conservative, solenoidal',
  },
  {
    id: 'curl-of-curl',
    name: 'Curl of a curl',
    tex: r`\nabla \times (\nabla \times \mathbf{A}) = \nabla(\nabla \cdot \mathbf{A}) - \nabla^2 \mathbf{A}`,
    where: r`$\nabla^2 \mathbf{A}$ is taken for each Cartesian component`,
    words: 'identity, wave equation',
  },
  {
    id: 'divergence-of-product',
    name: 'Divergence and curl of a product',
    tex: r`\begin{aligned}
\nabla \cdot (f\mathbf{A}) &= f\,(\nabla \cdot \mathbf{A}) + \mathbf{A} \cdot \nabla f \\
\nabla \times (f\mathbf{A}) &= f\,(\nabla \times \mathbf{A}) + \nabla f \times \mathbf{A}
\end{aligned}`,
    where: FIELDS,
    words: 'identity, product rule',
  },
  {
    id: 'divergence-of-cross-product',
    name: 'Divergence of a cross product',
    tex: r`\nabla \cdot (\mathbf{A} \times \mathbf{B}) = \mathbf{B} \cdot (\nabla \times \mathbf{A}) - \mathbf{A} \cdot (\nabla \times \mathbf{B})`,
    where: r`$\mathbf{A}$ and $\mathbf{B}$ are vector fields`,
    words: 'identity, poynting',
  },
  {
    id: 'volume-elements',
    name: 'Volume elements',
    tex: r`dV = \rho\,d\rho\,d\varphi\,dz, \qquad dV = r^2 \sin\theta\,dr\,d\theta\,d\varphi`,
    where: r`the first is for cylindrical and the second for spherical coordinates, with $\theta$ measured from the $z$ axis`,
    words: 'cylindrical, spherical, polar, triple integral',
  },
  {
    id: 'jacobian',
    name: 'Change of variables in a double integral',
    tex: r`\iint f\,dx\,dy = \iint f \left|\frac{\partial(x, y)}{\partial(u, v)}\right| du\,dv, \qquad
\frac{\partial(x, y)}{\partial(u, v)} = \begin{vmatrix} x_u & x_v \\ y_u & y_v \end{vmatrix}`,
    where: r`$x(u, v)$ and $y(u, v)$ give the old variables from the new ones`,
    holds: r`when the change is one to one and the determinant is not zero`,
    words: 'jacobian, substitution, polar coordinates',
  },
]
