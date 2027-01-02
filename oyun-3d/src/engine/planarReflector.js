// Gerçek zamanlı HDR düzlemsel ayna yansıma motoru (y = 0 su birikintileri & ıslak taş zemin)
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { isMobileDevice } from './rendererBackend.js';

export class PlanarReflector {
  constructor(renderer, quality = 'ultra') {
    this.renderer = renderer;
    this.isWebGL2 = renderer.capabilities.isWebGL2;
    this.refCam = new THREE.PerspectiveCamera();
    this.vpMatrix = new THREE.Matrix4();
    this._pos = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._tgt = new THREE.Vector3();
    this._clipPoint = new THREE.Vector3();
    this._clipNormal = new THREE.Vector3();
    this._clipPlane = new THREE.Vector4();
    this._clipQ = new THREE.Vector4();
    this._frame = 0;
    this.enabled = false;
    this.isMobile = false;
    this.rt = null;
    this.resolution = 0;
    this.applyQuality(quality);
  }

  applyQuality(quality, batterySaver = false) {
    this.isMobile = isMobileDevice();
    if (quality === 'low' || batterySaver || (this.isMobile && quality !== 'ultra')) {
      this.enabled = false;
      this.resolution = 0;
      if (this.rt) {
        this.rt.dispose();
        this.rt = null;
      }
      return;
    }

    const res = this.isMobile ? 256 : quality === 'ultra' ? 768 : quality === 'high' ? 512 : 320;
    this.enabled = true;
    if (this.rt && this.resolution === res) return;
    if (this.rt) this.rt.dispose();
    this.resolution = res;
    this.rt = new THREE.WebGLRenderTarget(res, res, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: (this.isWebGL2 && !this.isMobile) ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false
    });
  }

  get texture() {
    return this.rt ? this.rt.texture : null;
  }

  render(scene, camera, hiddenObjects = [], wetness = 1.0) {
    if (!this.enabled || !this.rt) return false;
    camera.getWorldPosition(this._pos);
    if (this._pos.y <= 0.08) return false;

    this._frame++;
    // Mobilde kuru havada düzlemsel yansıma sahnesini hiç çizme; ıslakken her 3. karede güncelle!
    if (this.isMobile) {
      if (wetness < 0.15) return false;
      if (this._frame % 3 !== 1) return true;
    } else if (wetness < 0.04) {
      return false;
    }

    camera.getWorldDirection(this._fwd);
    this._tgt.copy(this._pos).addScaledVector(this._fwd, 12);

    const rc = this.refCam;
    rc.fov = camera.fov;
    rc.aspect = camera.aspect;
    rc.near = camera.near;
    rc.far = Math.min(camera.far, 260);
    rc.position.set(this._pos.x, -this._pos.y, this._pos.z);
    rc.up.set(0, 1, 0);
    rc.lookAt(this._tgt.x, -this._tgt.y, this._tgt.z);
    rc.updateProjectionMatrix();
    rc.updateMatrixWorld(true);

    this.vpMatrix.multiplyMatrices(rc.projectionMatrix, rc.matrixWorldInverse);

    // Lengyel oblique near-plane clipping (y = -0.02, shader recompilation olmadan yeraltı geometrisini kes)
    this._clipPoint.set(0, -0.02, 0).applyMatrix4(rc.matrixWorldInverse);
    this._clipNormal.set(0, 1, 0).transformDirection(rc.matrixWorldInverse).normalize();
    this._clipPlane.set(
      this._clipNormal.x,
      this._clipNormal.y,
      this._clipNormal.z,
      -this._clipPoint.dot(this._clipNormal)
    );
    const proj = rc.projectionMatrix.elements;
    this._clipQ.set(
      (Math.sign(this._clipPlane.x) + proj[8]) / proj[0],
      (Math.sign(this._clipPlane.y) + proj[9]) / proj[5],
      -1.0,
      (1.0 + proj[10]) / proj[14]
    );
    const dotQ = this._clipPlane.dot(this._clipQ);
    if (dotQ > 0.001) {
      this._clipPlane.multiplyScalar(2.0 / dotQ);
      proj[2] = this._clipPlane.x;
      proj[6] = this._clipPlane.y;
      proj[10] = this._clipPlane.z + 1.0;
      proj[14] = this._clipPlane.w;
    }

    const prevVis = [];
    for (let i = 0; i < hiddenObjects.length; i++) {
      const obj = hiddenObjects[i];
      if (!obj) { prevVis.push(false); continue; }
      prevVis.push(obj.visible);
      obj.visible = false;
    }

    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevShadowAuto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(scene, rc);
    r.setRenderTarget(prevTarget);
    r.shadowMap.autoUpdate = prevShadowAuto;

    for (let i = 0; i < hiddenObjects.length; i++) {
      const obj = hiddenObjects[i];
      if (obj) obj.visible = prevVis[i];
    }

    return true;
  }

  dispose() {
    if (this.rt) {
      this.rt.dispose();
      this.rt = null;
    }
  }
}
