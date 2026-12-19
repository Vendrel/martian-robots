// Narrow, synchronous OpenCV SIFT boundary. Pixel data is supplied by the
// browser; no image codecs, network access, or dynamic JS generation is used.
#include <opencv2/core.hpp>
#include <opencv2/features2d.hpp>
#include <cstdint>
#include <vector>

namespace {
std::vector<cv::KeyPoint> points;
std::vector<float> positions;
cv::Mat descriptors;
}
extern "C" {
int landmark_sift(const std::uint8_t* pixels, int width, int height, int maximum) {
  // Larger pyramids must be split into tiles before crossing this boundary:
  // a 2048² noise control exhausts the deliberately bounded WASM heap.
  if (!pixels || width < 32 || height < 32 || width > 1024 || height > 1024 || maximum < 1 || maximum > 4000) return -1;
  points.clear(); positions.clear(); descriptors.release();
  cv::Mat image(height, width, CV_8UC1, const_cast<std::uint8_t*>(pixels));
  cv::SIFT::create(maximum, 3, 0.02)->detectAndCompute(image, cv::noArray(), points, descriptors);
  if (descriptors.rows != static_cast<int>(points.size()) || (descriptors.rows && (descriptors.cols != 128 || descriptors.type() != CV_32F))) return -2;
  // OpenCV may retain ties beyond nfeatures. Keep a strict memory/output bound.
  if (points.size() > static_cast<std::size_t>(maximum)) {
    points.resize(maximum);
    descriptors = descriptors.rowRange(0, maximum).clone();
  }
  positions.reserve(points.size() * 5);
  for (const auto& p : points) { positions.push_back(p.pt.x); positions.push_back(p.pt.y); positions.push_back(p.size); positions.push_back(p.angle); positions.push_back(p.response); }
  return static_cast<int>(points.size());
}
const float* landmark_positions() { return positions.data(); }
const float* landmark_descriptors() { return descriptors.ptr<float>(); }
void landmark_clear() { std::vector<cv::KeyPoint>().swap(points); std::vector<float>().swap(positions); descriptors.release(); }
}
