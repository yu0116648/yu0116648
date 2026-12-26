#pragma once

#include <memory>
#include <utility>
#include <vector>

template <typename T>
class ObjectPool {
public:
    explicit ObjectPool(size_t capacity)
        : m_capacity(capacity)
    {
        m_free.reserve(capacity);
        for (size_t i = 0; i < capacity; ++i)
            m_free.push_back(std::make_unique<T>());
    }

    template <typename... Args>
    T *acquire(Args &&...args)
    {
        if (m_free.empty()) {
            if (m_active.size() >= m_capacity)
                return nullptr;
            m_free.push_back(std::make_unique<T>());
        }
        std::unique_ptr<T> ptr = std::move(m_free.back());
        m_free.pop_back();
        T *raw = ptr.get();
        raw->reset(std::forward<Args>(args)...);
        m_active.push_back(std::move(ptr));
        return raw;
    }

    void release(T *object)
    {
        for (auto it = m_active.begin(); it != m_active.end(); ++it) {
            if (it->get() == object) {
                m_free.push_back(std::move(*it));
                m_active.erase(it);
                ++m_reuseCount;
                return;
            }
        }
    }

    void clear()
    {
        m_reuseCount += m_active.size();
        while (!m_active.empty()) {
            m_free.push_back(std::move(m_active.back()));
            m_active.pop_back();
        }
    }

    template <typename F>
    void forEachActive(F &&fn)
    {
        for (auto &ptr : m_active)
            fn(*ptr);
    }

    template <typename F>
    void forEachActive(F &&fn) const
    {
        for (const auto &ptr : m_active)
            fn(*ptr);
    }

    size_t activeCount() const { return m_active.size(); }
    size_t capacity() const { return m_capacity; }
    size_t reuseCount() const { return m_reuseCount; }

private:
    size_t m_capacity = 0;
    size_t m_reuseCount = 0;
    std::vector<std::unique_ptr<T>> m_free;
    std::vector<std::unique_ptr<T>> m_active;
};
